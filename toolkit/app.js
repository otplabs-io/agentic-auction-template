(function(){
'use strict';

var P = JSON.parse(document.getElementById('payload').textContent);
var DEALS = P.deals || [];
var UNVAL = P.unvalued || [];

/* ---------- helpers ---------- */
function fold(s){
  return (s==null?'':String(s)).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
}
function usd(n){
  if(n==null||isNaN(n)) return '';
  return '$'+Number(n).toLocaleString('en-US',{minimumFractionDigits:0,maximumFractionDigits:0});
}
function pct(n){ return n==null?'':Math.round(n*100)+'%'; }
function esc(s){
  return String(s==null?'':s).replace(/[&<>"']/g,function(c){
    return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];
  });
}
var CC_NAME = {FR:'France',IT:'Italy',ES:'Spain',PT:'Portugal',AT:'Austria'};
var dn = null;
try{ dn = new Intl.DisplayNames(['en'],{type:'region'}); }catch(e){}
function ccName(cc){
  if(!cc) return '';
  if(CC_NAME[cc]) return CC_NAME[cc];
  try{ return dn ? dn.of(cc) : cc; }catch(e){ return cc; }
}
var FLAG_OK = {FR:1,IT:1,ES:1,PT:1,AT:1};
function ccEmoji(cc){
  return String.fromCodePoint(0x1F1E6+(cc.charCodeAt(0)-65), 0x1F1E6+(cc.charCodeAt(1)-65));
}
function flagCell(cc){
  if(!cc) return '<span class="dash">—</span>';
  var name = esc(ccName(cc));
  if(FLAG_OK[cc]) return '<span class="cflag" title="'+name+'" role="img" aria-label="'+name+'">'+ccEmoji(cc)+'</span>';
  return '<span class="cflag fallback" title="'+name+'">'+esc(cc)+'</span>';
}
var SRC_LABEL = {
  ws_vintage:'Wine-Searcher, vintage',
  ws_adjacent:'Wine-Searcher, adjacent vintage',
  ws_allvintage:'Wine-Searcher, all vintages',
  ws_single_retailer:'Single retailer',
  auction:'Auction hammer',
  estimate:'Estimate from memory (not sourced)'
};
function lvl(r,i){ return (r.region_path && r.region_path[i]) || ''; }
function isEst(r){ return r.source_type==='estimate'; }
function link(id){ return 'https://www.winebid.com/BuyWine/Item/'+id; }

/* ---------- CellarTracker search link ----------
   CellarTracker wants every word of the search to be in its own name for the
   wine, so one word it leaves out returns nothing. Each removal below fixed a
   real miss or follows from one (tested 2026-12-23, see known-limits.md).
   Words that matched fine stay, because they shorten the list: Chateau, 1er
   Cru, Grand Cru, Rouge, Vieilles Vignes, Riserva. Accents must go: the site
   reads them in another encoding. The first three parameters are what make a
   signed-in search cover all wines instead of only your own cellar. */
var CT_SKIP = {domaine:1, maison:1, cuvee:1, les:1, le:1, la:1, du:1, de:1, des:1, et:1, and:1, en:1, aux:1};
function ctQuery(r){
  var w = r.wine.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .replace(/\u0153/g,'oe').replace(/\u00df/g,'ss').replace(/\u00f8/g,'o').replace(/[\u2018\u2019]/g,"'")
    .replace(/\([^)]*\)/g,' ').replace(/\b\d+-bottle lot\b.*$/i,' ').replace(/[&\/,]/g,' ')
    .replace(/[^\x20-\x7e]/g,' ');
  /* once a Champagne has a named cuvee, CellarTracker often drops its style */
  if(/\bcuvee\b/i.test(w)) w = w.replace(/\b(extra )?brut\b|\bblanc de blancs\b/gi,' ');
  var all = w.split(/\s+/).filter(Boolean);
  var keep = all.filter(function(x,i){
    x = x.toLowerCase();
    /* "Le Dome", "Chateau Le Prieure": here the article is most of the name */
    if((x==='le'||x==='la') && (i===0 || all[i-1].toLowerCase()==='chateau')) return true;
    return !CT_SKIP[x];
  });
  return (r.vintage==null?'NV':r.vintage)+' '+(keep.length ? keep : all).join(' ');
}
function ctLink(r){
  return 'https://www.cellartracker.com/list.asp?Table=List&iUserOverride=0&fInStock=0&szSearch='+
    encodeURIComponent(ctQuery(r)).replace(/%20/g,'+').replace(/'/g,'%27');
}

/* ---------- wine type ---------- */
/* The analyst's judgment of what is in the bottle -- the export has no such
   column. Stored unaccented so it survives a URL hash and a CSV round-trip;
   rendered with the accent. Ordered the way a list reads rather than
   alphabetically, so Red sits at one end and Dessert at the other. */
var WT_ORDER = ['Red','Rose','Orange','White','Sparkling','Dessert'];
var WT_LABEL = {Red:'Red',Rose:'Rosé',Orange:'Orange',White:'White',
                Sparkling:'Sparkling',Dessert:'Dessert'};
var WT_RANK = {};
WT_ORDER.forEach(function(t,i){ WT_RANK[t] = i+1; });
function wtLabel(t){ return WT_LABEL[t] || t || ''; }
function wtDot(t){ return '<span class="wt mini wt-'+esc(t)+'" aria-hidden="true"></span>'; }

/* The bottle: colour is the wine type, shape is the region's traditional
   bottle, and the level is the discount by volume, so half full = half price.
   35 is how many units of height hold a full bottle's volume at body width
   (the neck holds little). Lots with no market price are drawn full. */
function bottleShape(r){
  if(r.wine_type==='Sparkling') return 'chp';
  var g = lvl(r,1);
  if(/^(Burgundy|Beaujolais|Rh|Loire|Piedmont|Jura)/.test(g)) return 'bgy';
  if(/^Alsace/.test(g) || (r.country_code==='AT' && r.wine_type==='White')) return 'alz';
  return 'bdx';
}
/* Sparkling and white are both pale yellow, so sparkling also gets bubbles:
   [x, y, radius] from the bottom up, drawn only where there is wine. */
var FIZZ = [[4.8,43.5,1.25],[10.8,42.8,1.4],[7.7,40.6,1.15],[3.9,39.5,1.1],[12.1,39.4,1.1],
  [8.9,36.9,1.2],[5,35.6,1.2],[12,34.6,1.1],[8.2,32.6,1.1],[4.3,31.2,1.1],[11.4,29.6,1.1],
  [7.2,27.8,1],[9.6,24.4,1],[6.6,20.8,.9],[9,17,.8]];
function fizz(top){
  return FIZZ.filter(function(b){ return b[1]-b[2] > top+.4; }).map(function(b){
    return '<circle class="fizz" cx="'+b[0]+'" cy="'+b[1]+'" r="'+b[2]+'"/>'; }).join('');
}
function bottle(r){
  var t = r.wine_type, b = bottleShape(r), n = esc(wtLabel(t));
  var h = r.pct_below==null ? 46 : Math.max(1.5, Math.min(1,r.pct_below)*35);
  return '<span class="wt bottle wt-'+esc(t)+'" title="'+n+'" role="img" aria-label="'+n+'">'+
    '<svg viewBox="0 0 16 48" aria-hidden="true"><use class="glass" href="#b-'+b+'"/>'+
    '<rect class="juice" clip-path="url(#c-'+b+')" x="0" y="'+(46.5-h).toFixed(1)+'" width="16" height="'+h.toFixed(1)+'"/>'+
    (t==='Sparkling'?fizz(46.5-h):'')+
    (b==='chp'?'<path class="foil" d="M5.5 1.5h5v3h-.5v6H6v-6h-.5z"/>':'')+
    '<use class="line" href="#b-'+b+'"/></svg></span>';
}
var FORMAT_LABEL = {'1.5ltr':'1.5\u00a0L magnum','375ml':'375\u00a0ml half','500ml':'500\u00a0ml'};
function formatLabel(f){
  return !f || f==='750ml' ? '' : (FORMAT_LABEL[f] || String(f).replace(/\s*ltr$/,'\u00a0L'));
}
/* "St.-Émilion, Bordeaux, 1.5 L magnum". The standard 750ml goes unsaid. */
function placeLine(r){
  var a = [lvl(r,2), lvl(r,1)!==lvl(r,2)?lvl(r,1):'', formatLabel(r.format)].filter(Boolean);
  return flagCell(r.country_code)+esc(a.join(', '));
}
/* ---------- bid marks (added 2027-01-03) ----------
   Lots the user wants to remember to bid on. Kept in this browser's
   localStorage, keyed by lot id, so they survive reloads and the weekly
   republish (old ids simply stop matching). A "#m=id,id" link adds marks on
   another device: the "Copy link with marks" button builds one. */
var MARK_KEY = 'winebid-scout-marks', MARKS = {};
try{ MARKS = JSON.parse(localStorage.getItem(MARK_KEY)||'{}') || {}; }catch(e){ MARKS = {}; }
function saveMarks(){ try{ localStorage.setItem(MARK_KEY, JSON.stringify(MARKS)); }catch(e){} }
function isMarked(r){ return !!MARKS[r.id]; }
function setMark(r, on){
  if(on) MARKS[r.id] = {wine:r.wine, vintage:r.vintage, auction_date:P.auction_date||'', at:Date.now()};
  else delete MARKS[r.id];
  saveMarks();
}
var MARK_SVG = '<svg class="bm" viewBox="0 0 20 20" aria-hidden="true"><path d="M5 2.5h10v15l-5-3.6-5 3.6z"/></svg>';
function markBtn(r, wide){
  var on = isMarked(r);
  return '<button type="button" class="'+(wide?'ghost markbtn':'mark')+'" data-mark="'+r.id+'" aria-pressed="'+on+'"'+
    ' aria-label="'+(on?'Marked to bid: ':'Mark to bid: ')+esc(r.wine)+'" title="'+(on?'Marked to bid (click to unmark)':'Mark to remember to bid')+'">'+
    MARK_SVG+(wide?'<span>'+(on?'Marked to bid':'Mark to bid')+'</span>':'')+'</button>';
}
function marksLink(){
  var ids = DEALS.concat(UNVAL).filter(isMarked).map(function(r){return r.id;});
  return location.href.split('#')[0]+'#m='+ids.join(',');
}

/* ---------- sale (weekly auction vs a special sale such as WineBid Première) ----------
   A lot may carry its own premium_rate, auction and ends (added 2027-01-03):
   a special sale closes earlier and charges a higher buyer's premium. Lots
   without them belong to the weekly auction at the payload's premium_rate. */
var WD = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'], MO = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function dayLabel(iso){
  var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso||''); if(!m) return '';
  var d = new Date(Date.UTC(+m[1], +m[2]-1, +m[3]));
  return WD[d.getUTCDay()]+' '+MO[d.getUTCMonth()]+' '+d.getUTCDate();
}
function rateOf(r){ return r.premium_rate!=null ? r.premium_rate : (P.premium_rate||0); }
function saleOf(r){ return r.auction || 'Weekly auction'; }
function saleNote(r){
  if(!r.auction) return '';
  return r.auction+(r.ends?', closes '+dayLabel(r.ends):'')+', '+Math.round(rateOf(r)*100)+'% premium';
}
function saleBadge(r){
  if(!r.auction) return '';
  var short = r.auction.replace(/^WineBid\s+/,'');
  return '<span class="sale" title="'+esc(saleNote(r))+'">'+esc(short)+(r.ends?' · closes '+esc(dayLabel(r.ends).split(' ')[0]):'')+'</span>';
}
function wineCell(r){
  return '<span class="name"><span class="yr">'+(r.vintage==null?'NV':r.vintage)+'</span> '+
    '<a href="'+link(r.id)+'" target="_blank" rel="noopener noreferrer">'+esc(r.wine)+'</a>'+
    (r.personal_pick?'\u00a0'+pickBadge(r):'')+'\u00a0'+markBtn(r)+'</span>'+
    saleBadge(r)+
    '<span class="place">'+placeLine(r)+
      ' <a class="ct" href="'+esc(ctLink(r))+'" target="_blank" rel="noopener noreferrer" aria-label="Find '+esc(r.wine)+' on CellarTracker">CellarTracker</a></span>'+
    (r.flag?'<span class="standout">'+esc(r.flag)+'</span>':'');
}

/* ---------- personal pick ---------- */
/* Starred from the user's own cellar contents and tasting history -- see
   personal_pick.py. Solid star: a wine they rated above their own average.
   Outlined: one they own but haven't rated, or a place or grape they rate highly. Distinct from `flag` (Step 5's general benchmark/rarity
   judgment): this is specifically "matches your taste," not "objectively
   notable," and the two are independent -- a lot can carry either, both, or
   neither. */
function starSvg(level){
  return '<svg class="star '+(level==='similar'?'similar':'loved')+'" viewBox="0 0 20 20" aria-hidden="true">'+
    '<path d="M10 2.2l2.4 5 5.4.7-4 3.8 1 5.4-4.8-2.6-4.8 2.6 1-5.4-4-3.8 5.4-.7z"/></svg>';
}
function pickBadge(r){
  var reason = esc(r.pick_reason||'Matches your taste profile');
  return '<span class="pick" title="'+reason+'" role="img" aria-label="'+
    (r.pick_level==='similar'?'Similar to wines you love: ':'A wine you love: ')+reason+'">'+starSvg(r.pick_level)+'</span>';
}

/* ---------- critic score ---------- */
/* Jancis Robinson's score (out of 20) for lots WineBid's own critic filter puts
   at 16 or higher -- see jr_badge.py. jr_score is the string WineBid prints
   ("17", "17.5+"), or '' when its filter matches but it prints no score; that
   renders as "≥16", because "16+" is itself a real score in this notation.
   P.jr_checked is false/absent when the lookup did not run, which is not the
   same thing as "no lot qualifies" -- the footer says so. */
var JR_LABEL = 'Jancis Robinson ≥16';
/* "17+" sits between 17 and 17.5; a range counts as its midpoint. */
function jrNum(r){
  if(!r.jr16) return null;
  if(!r.jr_score) return 16;
  var n = r.jr_score.match(/\d+(\.\d+)?/g).map(Number);
  return (n.length>1 ? (n[0]+n[1])/2 : n[0]) + (/\+$/.test(r.jr_score) ? 0.25 : 0);
}
function jrText(r){ return r.jr_score || '≥16'; }
function jrBadge(r){
  if(!r.jr16) return '';
  var t = r.jr_score ? 'Jancis Robinson: '+r.jr_score+' out of 20'
                     : 'Jancis Robinson: 16 or higher out of 20. WineBid does not show the exact score.';
  return '<span class="jr" title="'+esc(t)+'" role="img" aria-label="'+esc(t)+'">JR '+esc(jrText(r))+'</span>';
}

/* ---------- searchable text ---------- */
[DEALS,UNVAL].forEach(function(set){
  set.forEach(function(r){
    r._country = ccName(r.country_code);
    r._search = fold([r.wine,r.region_raw,r.condition,r.flag,r.source,r._country,
                      r.vintage,r.format,wtLabel(r.wine_type),r.pick_reason,
                      r.jr16?'Jancis Robinson JR '+jrText(r):'',r.auction||''].join(' '));
  });
});

/* ---------- view definitions ---------- */
/* `cols` holds every column a view can sort by and export; `show` (in VIEWS)
   is what the table prints, in order. Vintage, region, format, star, standout
   and opening bid are printed inside the wine and price cells. */
var MORE_COL = {k:'more', label:'', type:'text', cls:'morecell', csv:false, sortable:false,
  get:function(){return '';},
  render:function(r){ return '<button class="more" aria-expanded="false" aria-label="Details for '+esc(r.wine)+'"></button>'; }};
var COLS_DEALS = [
  {k:'pick', label:'', hint:'personal pick', type:'rank', cls:'pickcell',
   get:function(r){return r.personal_pick?(r.pick_rank||1):0;},
   render:function(r){ return pickBadge(r); }},
  {k:'country', label:'', hint:'country', type:'text', get:function(r){return r._country;},
   render:function(r){ return flagCell(r.country_code); }},
  {k:'wine_type', label:'', hint:'wine type', type:'rank', cls:'wtcell',
   get:function(r){return WT_RANK[r.wine_type]||0;},
   render:bottle},
  {k:'wine', label:'Wine', type:'text', cls:'wine', get:function(r){return fold(r.wine);}, render:wineCell},
  {k:'jr', label:'JR', hint:'Jancis Robinson score', type:'rank', cls:'jrcell',
   get:function(r){return jrNum(r)||0;},
   render:function(r){ return jrBadge(r); }},
  {k:'vintage',label:'Vint',   type:'num', cls:'num', get:function(r){return r.vintage==null?-1:r.vintage;},
   render:function(r){ return r.vintage==null?'<span class="dash">NV</span>':r.vintage; }},
  {k:'format',label:'Format',  type:'text', get:function(r){return r.format||'';},
   render:function(r){ return esc(r.format||''); }},
  {k:'region',label:'Region',  type:'text', get:function(r){return fold(lvl(r,1));},
   render:function(r){ return esc(lvl(r,1))||'<span class="dash">—</span>'; }},
  {k:'subregion',label:'Subregion', type:'text', get:function(r){return fold(lvl(r,2));},
   render:function(r){ return esc(lvl(r,2))||'<span class="dash">—</span>'; }},
  {k:'qty',   label:'Qty',     type:'num', cls:'num', get:function(r){return r.qty||0;},
   render:function(r){ return r.qty==null?'':r.qty; }},
  {k:'reserve',label:'Reserve',type:'num', cls:'num', get:function(r){return r.reserve;},
   render:function(r){ return usd(r.reserve); }},
  {k:'buyer_price',label:'Buyer price', th:'You pay', type:'num', cls:'num', get:function(r){return r.buyer_price;},
   render:function(r){ return '<span class="pay">'+usd(r.buyer_price)+'</span><span class="bid">'+usd(r.reserve)+' bid</span>'; }},
  {k:'market',label:'Market',  type:'num', cls:'num', get:function(r){return r.market;},
   render:function(r){ return '<span class="pre">worth </span>'+(isEst(r) ? '<span class="est" title="Estimated from general knowledge of collector-grade wine prices, not a sourced market price">≈'+usd(r.market)+' <i>est.</i></span>' : usd(r.market)); }},
  {k:'pct_below',label:'% Below', th:'Discount', type:'num', get:function(r){return r.pct_below;},
   render:function(r){
     return '<span class="cut '+esc(r.tag)+'">'+bottle(r)+'<span class="v" title="'+esc(r.tag)+': '+pct(r.pct_below)+' below market">'+pct(r.pct_below)+'</span></span>';
   }},
  {k:'tag',   label:'Tag',     type:'rank', get:function(r){return {Good:1,Great:2,Steal:3}[r.tag]||0;},
   render:function(r){ return '<span class="tag '+esc(r.tag)+'">'+esc(r.tag)+'</span>'; }},
  {k:'condition',label:'Condition', type:'text', get:function(r){return fold(r.condition);},
   render:function(r){ return r.condition ? '<span class="small clamp" title="'+esc(r.condition)+'">'+esc(r.condition)+'</span>' : ''; }},
  {k:'flag',  label:'Standout',type:'text', get:function(r){return fold(r.flag);},
   render:function(r){ return r.flag ? '<span class="standout" title="'+esc(r.flag)+'">'+esc(r.flag)+'</span>'
                                     : '<span class="dash">—</span>'; }},
  {k:'source',label:'Market source', th:'Where the market price is from', type:'text', get:function(r){return fold(r.source);},
   render:function(r){ return '<span class="small clamp" title="'+esc(r.source)+'">'+esc(r.source)+'</span>'; }},
  MORE_COL
];

var COLS_UNVAL = [
  {k:'pick', label:'', hint:'personal pick', type:'rank', cls:'pickcell',
   get:function(r){return r.personal_pick?(r.pick_rank||1):0;},
   render:function(r){ return pickBadge(r); }},
  {k:'country', label:'', hint:'country', type:'text', get:function(r){return r._country;},
   render:function(r){ return flagCell(r.country_code); }},
  {k:'wine_type', label:'', hint:'wine type', type:'rank', cls:'wtcell',
   get:function(r){return WT_RANK[r.wine_type]||0;},
   render:bottle},
  {k:'wine', label:'Wine', type:'text', cls:'wine', get:function(r){return fold(r.wine);}, render:wineCell},
  {k:'jr', label:'JR', hint:'Jancis Robinson score', type:'rank', cls:'jrcell',
   get:function(r){return jrNum(r)||0;},
   render:function(r){ return jrBadge(r); }},
  {k:'vintage',label:'Vint', type:'num', cls:'num', get:function(r){return r.vintage==null?-1:r.vintage;},
   render:function(r){ return r.vintage==null?'<span class="dash">NV</span>':r.vintage; }},
  {k:'format',label:'Format', type:'text', get:function(r){return r.format||'';},
   render:function(r){ return esc(r.format||''); }},
  {k:'region',label:'Region', type:'text', get:function(r){return fold(lvl(r,1));},
   render:function(r){ return esc(lvl(r,1))||'<span class="dash">—</span>'; }},
  {k:'subregion',label:'Subregion', type:'text', get:function(r){return fold(lvl(r,2));},
   render:function(r){ return esc(lvl(r,2))||'<span class="dash">—</span>'; }},
  {k:'reserve',label:'Reserve', th:'Opening bid', type:'num', cls:'num', get:function(r){return r.reserve;},
   render:function(r){ return '<span class="pay">'+usd(r.reserve)+'</span>'; }},
  {k:'condition',label:'Condition', type:'text', get:function(r){return fold(r.condition);},
   render:function(r){ return r.condition ? '<span class="small clamp" title="'+esc(r.condition)+'">'+esc(r.condition)+'</span>' : ''; }},
  MORE_COL
];

/* facet + range definitions per view */
var FACETS = {
  country:  {label:'Country',    of:function(r){return r.country_code;}, disp:function(v){return ccName(v);}, cascade:0},
  region:   {label:'Region',     of:function(r){return lvl(r,1);},       disp:function(v){return v;},         cascade:1},
  subregion:{label:'Subregion',  of:function(r){return lvl(r,2);},       disp:function(v){return v;},         cascade:2},
  format:   {label:'Format',     of:function(r){return r.format;},       disp:function(v){return v;}},
  wtype:    {label:'Wine type',  of:function(r){return r.wine_type;},    disp:function(v){return wtLabel(v);},
             mark:wtDot,
             order:WT_ORDER},
  sale:     {label:'Auction',    of:function(r){return saleOf(r);},      disp:function(v){return v;}},
  critic:   {label:'Critic score', of:function(r){return r.jr16?'jr16':null;}, disp:function(v){return v==='jr16'?JR_LABEL:v;}},
  tag:      {label:'Deal tag',   of:function(r){return r.tag;},          disp:function(v){return v;}, order:['Steal','Great','Good']},
  src:      {label:'Market source', of:function(r){return r.source_type;}, disp:function(v){return SRC_LABEL[v]||v;}}
};
var RANGES = {
  pct:     {label:'% below market', of:function(r){return r.pct_below;}, fmt:function(v){return Math.round(v*100)+'%';}, step:0.01, hist:true},
  jr:      {label:'Jancis Robinson score', of:jrNum, step:0.25,
            fmt:function(v){ var b = Math.floor(v*2)/2; return b+(v>b?'+':''); }},
  reserve: {label:'Opening bid',    of:function(r){return r.reserve;},      fmt:usd, step:1},
  buyer:   {label:'You pay, with premium', of:function(r){return r.buyer_price;},  fmt:usd, step:1},
  market:  {label:'Market price',   of:function(r){return r.market;},    fmt:usd, step:1},
  vintage: {label:'Vintage',        of:function(r){return r.vintage;},   fmt:function(v){return String(Math.round(v));}, step:1}
};
var VIEWS = {
  deals:   {rows:DEALS, cols:COLS_DEALS, show:['pct_below','wine','jr','buyer_price','market','qty','condition','source','more'], facets:['country','region','subregion','wtype','critic','format','tag','src','sale'],
            ranges:['pct','jr','buyer','reserve','market','vintage'], defaultSort:{col:'pct_below',dir:-1}},
  unvalued:{rows:UNVAL, cols:COLS_UNVAL, show:['wine_type','wine','jr','reserve','condition','more'], facets:['country','region','subregion','wtype','critic','format','sale'],
            ranges:['jr','reserve','vintage'], defaultSort:{col:'reserve',dir:-1}}
};

/* ---------- state ---------- */
var state = {
  view:'deals', q:'',
  sel:{country:[],region:[],subregion:[],wtype:[],critic:[],format:[],tag:[],src:[],sale:[]},
  rng:{},               /* key -> [lo,hi] or null when untouched */
  sort:{col:'pct_below',dir:-1},
  standouts:false,
  picks:false,
  marked:false,
  noEst:false
};
var BOUNDS = {};        /* view -> key -> [min,max] */

function computeBounds(){
  Object.keys(VIEWS).forEach(function(v){
    BOUNDS[v] = {};
    VIEWS[v].ranges.forEach(function(k){
      var vals = VIEWS[v].rows.map(RANGES[k].of).filter(function(x){return x!=null && !isNaN(x);});
      BOUNDS[v][k] = vals.length ? [Math.min.apply(null,vals),Math.max.apply(null,vals)] : [0,1];
    });
  });
}
function bound(k){ return BOUNDS[state.view][k]; }
function rngOf(k){ return state.rng[k] || bound(k).slice(); }
function rngTouched(k){
  var r = state.rng[k]; if(!r) return false;
  var b = bound(k);
  return r[0]>b[0] || r[1]<b[1];
}

/* ---------- filtering ---------- */
function matches(r, except){
  var skip = except==null ? [] : (typeof except==='string' ? [except] : except);
  except = null;
  if(state.q){
    var terms = fold(state.q).split(/\s+/).filter(Boolean);
    for(var i=0;i<terms.length;i++) if(r._search.indexOf(terms[i])<0) return false;
  }
  if(state.view==='deals'){
    if(state.standouts && !r.flag) return false;
    if(state.noEst && isEst(r)) return false;
  }
  if(state.picks && !r.personal_pick) return false;
  if(state.marked && !isMarked(r)) return false;
  var cfg = VIEWS[state.view];
  for(var fi=0;fi<cfg.facets.length;fi++){
    var key = cfg.facets[fi];
    if(skip.indexOf(key)>=0) continue;
    var sel = state.sel[key];
    if(sel.length && sel.indexOf(FACETS[key].of(r))<0) return false;
  }
  for(var ri=0;ri<cfg.ranges.length;ri++){
    var rk = cfg.ranges[ri];
    if(skip.indexOf(rk)>=0) continue;
    if(!rngTouched(rk)) continue;
    var v = RANGES[rk].of(r);
    if(v==null || isNaN(v)) return false;
    var rr = rngOf(rk);
    if(v<rr[0] || v>rr[1]) return false;
  }
  return true;
}
function filtered(){ return VIEWS[state.view].rows.filter(function(r){return matches(r,null);}); }

function activeCount(){
  var n = 0, cfg = VIEWS[state.view];
  cfg.facets.forEach(function(k){ if(state.sel[k].length) n++; });
  cfg.ranges.forEach(function(k){ if(rngTouched(k)) n++; });
  if(state.q) n++;
  if(state.view==='deals' && state.standouts) n++;
  if(state.view==='deals' && state.noEst) n++;
  if(state.picks) n++;
  if(state.marked) n++;
  return n;
}

/* ---------- sorting ---------- */
function sorted(rows){
  var cfg = VIEWS[state.view];
  var col = cfg.cols.filter(function(c){return c.k===state.sort.col;})[0];
  if(!col) col = cfg.cols.filter(function(c){return c.k===cfg.defaultSort.col;})[0];
  var dir = state.sort.dir, get = col.get;
  return rows.slice().sort(function(a,b){
    var x = get(a), y = get(b);
    if(x==null) x = col.type==='text'?'':-Infinity;
    if(y==null) y = col.type==='text'?'':-Infinity;
    if(x<y) return -1*dir;
    if(x>y) return 1*dir;
    return (a.wine||'').localeCompare(b.wine||'');
  });
}

/* ---------- sort menu ----------
   The one sort control that works at every width: the list layout has no
   column headers, and several sortable fields have no column of their own.
   Header clicks drive the same state. A sort reached only by a header click
   is added to the menu while it is active. */
var SORTS = [
  ['pct_below',-1,'Biggest discount'], ['buyer_price',1,'Lowest price'], ['buyer_price',-1,'Highest price'],
  ['reserve',-1,'Highest opening bid'], ['reserve',1,'Lowest opening bid'],
  ['market',-1,'Highest market price'], ['jr',-1,'Highest Jancis Robinson score'], ['pick',-1,'My picks first'],
  ['vintage',1,'Oldest vintage'], ['vintage',-1,'Youngest vintage'],
  ['region',1,'Region, A to Z'], ['wine',1,'Wine name, A to Z'], ['wine_type',1,'Wine type, reds first']
];
function buildMobileSort(){
  var sel = document.getElementById('mobileSort'), cfg = VIEWS[state.view];
  var list = SORTS.filter(function(s){ return cfg.cols.some(function(c){ return c.k===s[0]; }); });
  if(!list.some(function(s){ return s[0]===state.sort.col && s[1]===state.sort.dir; })){
    var c = cfg.cols.filter(function(c){ return c.k===state.sort.col; })[0];
    if(c) list = list.concat([[c.k, state.sort.dir, (c.th||c.label||c.hint)+(state.sort.dir>0?', ascending':', descending')]]);
  }
  sel.innerHTML = list.map(function(s){ return '<option value="'+s[0]+':'+s[1]+'">'+esc(s[2])+'</option>'; }).join('');
  sel.value = state.sort.col+':'+state.sort.dir;
}

/* ---------- URL hash ---------- */
var HKEYS = {country:'c',region:'rg',subregion:'sr',wtype:'wt',critic:'cr',format:'fmt',tag:'tag',src:'src',sale:'sa'};
function writeHash(){
  var p = [];
  if(state.view!=='deals') p.push('v='+state.view);
  if(state.q) p.push('q='+encodeURIComponent(state.q));
  Object.keys(HKEYS).forEach(function(k){
    if(state.sel[k].length) p.push(HKEYS[k]+'='+state.sel[k].map(encodeURIComponent).join(','));
  });
  Object.keys(RANGES).forEach(function(k){
    if(VIEWS[state.view].ranges.indexOf(k)>=0 && rngTouched(k)){
      var r = rngOf(k); p.push(k+'='+r[0]+'~'+r[1]);
    }
  });
  var d = VIEWS[state.view].defaultSort;
  if(state.sort.col!==d.col || state.sort.dir!==d.dir) p.push('so='+state.sort.col+':'+(state.sort.dir>0?'a':'d'));
  if(state.standouts) p.push('st=1');
  if(state.picks) p.push('pp=1');
  if(state.marked) p.push('mk=1');
  if(state.noEst) p.push('ne=1');
  var h = p.join('&');
  var target = h ? '#'+h : location.pathname+location.search;
  /* Chrome gives local files an opaque origin, and some builds reject
     replaceState there. Fall back to a plain fragment write, which is always
     allowed; never let a blocked history write break the render. */
  clearTimeout(writeHash._t);
  writeHash._t = setTimeout(function(){
    try{ history.replaceState(null,'',target); }
    catch(e){
      try{ if(location.hash !== (h?'#'+h:'')) location.hash = h; }catch(e2){}
    }
  },200);
}
function readHash(){
  var h = location.hash.replace(/^#/,''); if(!h) return;
  var rev = {}; Object.keys(HKEYS).forEach(function(k){ rev[HKEYS[k]] = k; });
  h.split('&').forEach(function(part){
    var i = part.indexOf('='); if(i<0) return;
    var k = part.slice(0,i), v = part.slice(i+1);
    if(k==='v' && VIEWS[v]) state.view = v;
    else if(k==='q') state.q = decodeURIComponent(v);
    else if(rev[k]) state.sel[rev[k]] = v.split(',').map(decodeURIComponent).filter(Boolean);
    else if(RANGES[k]){
      var mm = v.split('~').map(Number);
      if(mm.length===2 && !isNaN(mm[0]) && !isNaN(mm[1])) state.rng[k] = mm;
    }
    else if(k==='so'){
      var s = v.split(':'); state.sort = {col:s[0], dir:s[1]==='a'?1:-1};
    }
    else if(k==='st') state.standouts = v==='1';
    else if(k==='pp') state.picks = v==='1';
    else if(k==='mk') state.marked = v==='1';
    else if(k==='m'){                                   /* shared marks: add them here */
      var byId = {}; DEALS.concat(UNVAL).forEach(function(r){ byId[r.id] = r; });
      v.split(',').forEach(function(id){ if(byId[id]) setMark(byId[id], true); });
      state.marked = true;
    }
    else if(k==='ne') state.noEst = v==='1';
  });
}

/* ---------- rendering: rail ---------- */
/* A parent level ignores its own children when counting options, so selecting
   a region never strands you unable to switch country. */
var CHILD_IGNORE = {country:['country','region','subregion'], region:['region','subregion'], subregion:['subregion']};

function facetOptions(key){
  var f = FACETS[key];
  var pool = VIEWS[state.view].rows.filter(function(r){ return matches(r, CHILD_IGNORE[key] || key); });
  var counts = {};
  pool.forEach(function(r){ var v = f.of(r); if(v) counts[v] = (counts[v]||0)+1; });
  state.sel[key].forEach(function(v){ if(!(v in counts)) counts[v] = 0; });
  var keys = Object.keys(counts);
  if(f.order) keys.sort(function(a,b){ return f.order.indexOf(a)-f.order.indexOf(b); });
  else keys.sort(function(a,b){ return String(f.disp(a)).localeCompare(String(f.disp(b))); });
  return keys.map(function(v){ return {v:v, n:counts[v], label:f.disp(v)}; });
}

/* Sections the reader opened or closed stay that way when the rail rebuilds. */
var OPEN = {country:true, wtype:true, pct:true, jr:true, buyer:true, shortlists:true};
function buildRail(){
  var cfg = VIEWS[state.view], html = '';
  cfg.facets.forEach(function(key){
    var opts = facetOptions(key), sel = state.sel[key];
    if(!opts.length) return;
    if(key==='sale' && opts.length<2 && !sel.length) return;   /* only one sale this week: nothing to choose */
    var open = sel.length>0 || OPEN[key];
    html += '<details class="fgroup"'+(open?' open':'')+' data-facet="'+key+'">'+
      '<summary><span class="caret"></span>'+esc(FACETS[key].label)+
      (sel.length?'<span class="count">'+sel.length+'</span>':'')+'</summary>'+
      '<div class="fbody'+(opts.length>8?' scrolly':'')+'">';
    opts.forEach(function(o){
      var on = sel.indexOf(o.v)>=0;
      var mark = FACETS[key].mark ? FACETS[key].mark(o.v) : '';
      html += '<label class="opt'+(o.n===0&&!on?' off':'')+'">'+
        '<input type="checkbox" data-facet="'+key+'" value="'+esc(o.v)+'"'+(on?' checked':'')+'>'+
        mark+'<span class="lab">'+esc(o.label)+'</span><span class="n">'+o.n+'</span></label>';
    });
    html += '</div></details>';
  });

  cfg.ranges.forEach(function(key){
    if(key==='jr' && !cfg.rows.some(function(r){return r.jr16;})) return;
    var R = RANGES[key], b = bound(key), cur = rngOf(key);
    var histHtml = '';
    if(R.hist){
      var bins = 16, counts = new Array(bins).fill(0), max = 0;
      VIEWS[state.view].rows.forEach(function(r){
        var v = R.of(r); if(v==null) return;
        var i = Math.min(bins-1, Math.floor((v-b[0])/((b[1]-b[0])||1)*bins));
        counts[i]++;
      });
      max = Math.max.apply(null,counts)||1;
      histHtml = '<div class="hist">'+counts.map(function(c,i){
        var lo = b[0]+(b[1]-b[0])*i/bins, hi = b[0]+(b[1]-b[0])*(i+1)/bins;
        var on = hi>=cur[0] && lo<=cur[1];
        return '<span class="'+(on?'on':'')+'" style="height:'+Math.max(2,Math.round(c/max*100))+'%"></span>';
      }).join('')+'</div>';
    }
    var span = (b[1]-b[0])||1;
    var fl = (cur[0]-b[0])/span*100, fr = (cur[1]-b[0])/span*100;
    html += '<details class="fgroup"'+(OPEN[key]||rngTouched(key)?' open':'')+' data-range="'+key+'">'+
      '<summary><span class="caret"></span>'+esc(R.label)+
      (rngTouched(key)?'<span class="count">on</span>':'')+'</summary>'+
      '<div class="fbody"><div class="range">'+
        '<div class="vals"><span>'+esc(R.fmt(cur[0]))+'</span><span>'+esc(R.fmt(cur[1]))+'</span></div>'+
        '<div class="track">'+histHtml+
          '<div class="rail-line"></div><div class="fill" style="left:'+fl+'%;right:'+(100-fr)+'%"></div>'+
          '<input type="range" data-range="'+key+'" data-side="lo" min="'+b[0]+'" max="'+b[1]+'" step="'+R.step+'" value="'+cur[0]+'" aria-label="'+esc(R.label)+' minimum">'+
          '<input type="range" data-range="'+key+'" data-side="hi" min="'+b[0]+'" max="'+b[1]+'" step="'+R.step+'" value="'+cur[1]+'" aria-label="'+esc(R.label)+' maximum">'+
        '</div>'+
        (key==='pct' ? '<div class="note">Lots less than '+Math.round(b[0]*100)+'% below market are not listed.</div>' : '')+
      '</div></div></details>';
  });

  {
    var shortlistRows = VIEWS[state.view].rows;
    html += '<details class="fgroup"'+(OPEN.shortlists?' open':'')+' data-list="shortlists"><summary><span class="caret"></span>Shortlists</summary><div class="fbody">'+
      '<label class="opt"><input type="checkbox" id="fPicks"'+(state.picks?' checked':'')+'>'+
      '<span class="lab">Personal picks only</span><span class="n">'+shortlistRows.filter(function(r){return r.personal_pick;}).length+'</span></label>';
    if(state.view==='deals'){
      html += '<label class="opt"><input type="checkbox" id="fStandouts"'+(state.standouts?' checked':'')+'>'+
        '<span class="lab">Standouts only</span><span class="n">'+DEALS.filter(function(r){return r.flag;}).length+'</span></label>';
      html += '<label class="opt"><input type="checkbox" id="fNoEst"'+(state.noEst?' checked':'')+'>'+
        '<span class="lab">Hide estimated prices</span><span class="n">'+DEALS.filter(isEst).length+'</span></label>';
    }
    html += '</div></details>';
  }
  document.getElementById('railBody').innerHTML = html;
  document.getElementById('btnClear').disabled = activeCount()===0;
}

/* ---------- rendering: chips ---------- */
function buildChips(){
  var out = [], cfg = VIEWS[state.view];
  if(state.q) out.push(chip('Search','“'+state.q+'”','q',''));
  /* tag, critic and picks show as pressed quick filters instead */
  cfg.facets.forEach(function(k){
    if(k==='tag' || k==='critic' || k==='sale') return;
    state.sel[k].forEach(function(v){ out.push(chip(FACETS[k].label, FACETS[k].disp(v), 'facet', k+'|'+v)); });
  });
  cfg.ranges.forEach(function(k){
    if(rngTouched(k)){
      var r = rngOf(k);
      out.push(chip(RANGES[k].label, RANGES[k].fmt(r[0])+' – '+RANGES[k].fmt(r[1]), 'range', k));
    }
  });
  if(state.view==='deals' && state.standouts) out.push(chip('','Standouts only','standouts',''));
  if(state.view==='deals' && state.noEst) out.push(chip('','Hiding estimated prices','noest',''));
  document.getElementById('chips').innerHTML = out.join('');
}
function chip(label,val,kind,arg){
  return '<span class="chip">'+(label?'<b>'+esc(label)+':</b> ':'')+esc(val)+
         '<button data-chip="'+kind+'" data-arg="'+esc(arg)+'" aria-label="Remove filter">×</button></span>';
}

/* ---------- rendering: table ---------- */
var lastRows = [];
function buildTable(){
  var cfg = VIEWS[state.view];
  var rows = sorted(filtered());
  lastRows = rows;

  var shown = cfg.show.map(function(k){ return cfg.cols.filter(function(c){return c.k===k;})[0]; });
  document.getElementById('head').innerHTML = shown.map(function(c){
    if(c.sortable===false) return '<th data-col="'+c.k+'"></th>';
    var on = state.sort.col===c.k;
    var ar = on ? (state.sort.dir>0?'ascending':'descending') : 'none';
    return '<th data-col="'+c.k+'"'+(c.cls==='num'?' class="num"':'')+' aria-sort="'+ar+'"><button title="Sort by '+esc(c.label||c.hint||c.k)+'">'+
      esc(c.th||c.label)+'<span class="arrow">'+(on&&state.sort.dir>0?'▲':'▼')+'</span></button></th>';
  }).join('');

  var body = document.getElementById('body');
  if(!rows.length){
    body.innerHTML = '';
    document.getElementById('emptyState').hidden = false;
    var n = activeCount();
    document.getElementById('emptyWhy').textContent =
      n ? n+' filter'+(n===1?'':'s')+' active. Remove one, or clear them all.'
        : 'This view has no lots.';
  } else {
    document.getElementById('emptyState').hidden = true;
    var html = new Array(rows.length);
    for(var i=0;i<rows.length;i++){
      var r = rows[i], tds = '';
      for(var j=0;j<shown.length;j++){
        var c = shown[j];
        tds += '<td data-col="'+esc(c.k)+'"'+(c.cls?' class="'+c.cls+'"':'')+'>'+c.render(r)+'</td>';
      }
      html[i] = '<tr data-id="'+r.id+'">'+tds+'</tr>';
    }
    body.innerHTML = html.join('');
  }
  buildMobileSort();

  var total = cfg.rows.length;
  document.getElementById('footCount').textContent =
    rows.length===total ? total+' lots' : rows.length+' of '+total+' lots';
  document.getElementById('footNote').textContent =
    state.view==='deals' ? ('You pay = opening bid + '+Math.round((P.premium_rate||0)*100)+'% premium'+premiumExtra()+'. Discounts are measured on that; tax and shipping are extra.')
                         : 'No reliable market price was found for these lots, so they are not ranked.';
  if(!P.jr_checked) document.getElementById('footNote').textContent +=
    ' Jancis Robinson scores were not collected for this auction.';
}

function premiumExtra(){
  var seen = {}, out = [];
  DEALS.concat(UNVAL).forEach(function(r){
    if(r.auction && r.premium_rate!=null && r.premium_rate!==P.premium_rate && !seen[r.auction]){
      seen[r.auction] = 1; out.push(Math.round(r.premium_rate*100)+'% on '+r.auction.replace(/^WineBid\s+/,'')+' lots');
    }
  });
  return out.length ? ' ('+out.join(', ')+')' : '';
}
/* ---------- rendering: opening line and quick filters ---------- */
function buildSummary(){
  var el = document.getElementById('summary'), all = VIEWS[state.view].rows.length;
  var rows = filtered(), n = rows.length;
  var count = n===all ? all.toLocaleString('en-US') : n+' of '+all.toLocaleString('en-US');
  document.getElementById('railDone').textContent = 'Show '+n+(n===1?' lot':' lots');
  document.getElementById('railToggleMobile').textContent = activeCount() ? 'Filters ('+activeCount()+')' : 'Filters';
  if(state.view!=='deals'){
    el.innerHTML = '<h1>'+count+(all===1?' lot':' lots')+' with no price found</h1>'+
      '<p>They passed the screen, but no reliable market price turned up.</p>';
    return;
  }
  var ps = rows.map(function(r){return r.pct_below;}).sort(function(a,b){return a-b;});
  var med = n ? (n%2 ? ps[(n-1)/2] : (ps[n/2-1]+ps[n/2])/2) : null;
  el.innerHTML = '<h1>'+count+(all===1?' lot':' lots')+' below market</h1>'+
    '<p>'+(n>2 ? 'Half are at least '+pct(med)+' below. The best is '+pct(ps[n-1])+'. ' : '')+
    'A half-full bottle means half price.</p>';
}
var TIER_NOTE = {Steal:'55% or more below market', Great:'40% to 55% below market', Good:'25% to 40% below market'};
function buildQuick(){
  var out = [], rows = VIEWS[state.view].rows;
  function btn(id, on, mark, label, n, title){
    out.push('<button data-quick="'+id+'" aria-pressed="'+on+'"'+(title?' title="'+title+'"':'')+'>'+mark+label+' <span class="n">'+n+'</span></button>');
  }
  if(state.view==='deals') FACETS.tag.order.forEach(function(t){
    btn('tag|'+t, state.sel.tag.indexOf(t)>=0, '<span class="key '+t+'"></span>', t,
        rows.filter(function(r){ return r.tag===t && matches(r,'tag'); }).length, TIER_NOTE[t]);
  });
  if(rows.some(function(r){return r.jr16;}))
    btn('critic|jr16', state.sel.critic.length>0, '', 'JR ≥16',
        rows.filter(function(r){ return r.jr16 && matches(r,'critic'); }).length, 'Jancis Robinson scored it 16 or higher out of 20');
  var sales = {}; rows.forEach(function(r){ if(r.auction) sales[r.auction] = r; });
  if(Object.keys(sales).length)
    btn('sale|Weekly auction', state.sel.sale.indexOf('Weekly auction')>=0, '', 'Weekly'+(P.auction_date?' · closes '+dayLabel(P.auction_date).split(' ')[0]:''),
        rows.filter(function(r){ return !r.auction && matches(r,'sale'); }).length,
        'Only the weekly auction: leaves out special-sale lots'+(P.auction_date?'; closes '+dayLabel(P.auction_date):''));
  Object.keys(sales).forEach(function(a){
    btn('sale|'+a, state.sel.sale.indexOf(a)>=0, '', a.replace(/^WineBid\s+/,'')+(sales[a].ends?' · closes '+dayLabel(sales[a].ends).split(' ')[0]:''),
        rows.filter(function(r){ return r.auction===a && matches(r,'sale'); }).length, saleNote(sales[a]));
  });
  if(rows.some(function(r){return r.personal_pick;}))
    btn('picks', state.picks, '<span class="pick">'+starSvg('loved')+'</span>', 'My picks',
        rows.filter(function(r){ return r.personal_pick && matches(r,null); }).length, 'Solid star: a wine you rated above your average. Outlined star: one you own, or a place or grape you rate highly.');
  var nMarked = rows.filter(isMarked).length;
  if(nMarked || state.marked)
    btn('marked', state.marked, MARK_SVG, 'To bid',
        rows.filter(function(r){ return isMarked(r) && matches(r,null); }).length, 'Lots you marked to remember to bid on (saved in this browser)');
  if(state.marked && nMarked)
    out.push('<button data-share="1" title="Copy a link that adds these marks in another browser">Copy link with marks</button>');
  document.getElementById('quick').innerHTML = out.join('');
}

/* ---------- funnel ---------- */
function buildFunnel(){
  var f = P.funnel;
  var host = document.getElementById('funnelPanel');
  if(!f){ host.hidden = true; return; }
  document.getElementById('funnelTitle').textContent =
    'How '+Number(f.total||0).toLocaleString('en-US')+' lots became '+DEALS.length;
  var steps = [
    ['In this week’s auction','total'],['From the five countries','after_country'],['Dry wines','after_dessert'],
    ['Opening at $150 or less','after_price'],['In sound condition','after_condition'],
    ['Priced','valued'],['No price found','unvalued'],['Deals','deals']
  ].filter(function(s){ return f[s[1]]!=null; });
  var prev = null;
  document.getElementById('funnelBody').innerHTML = steps.map(function(s){
    var v = f[s[1]], drop = (prev!=null && v<prev && s[1]!=='unvalued' && s[1]!=='deals') ? ((prev-v).toLocaleString('en-US')+' dropped') : '';
    if(['total','after_country','after_dessert','after_price','after_condition'].indexOf(s[1])>=0) prev = v;
    return '<div class="fstep"><span class="k">'+s[0]+'</span><span class="v">'+v.toLocaleString('en-US')+'</span>'+
           (drop?'<span class="d">'+drop+'</span>':'')+'</div>';
  }).join('');
}

/* ---------- CSV ---------- */
function csv(){
  var cfg = VIEWS[state.view];
  var cols = cfg.cols.filter(function(c){ return c.csv!==false; });
  var head = cols.map(function(c){
    return c.k==='country' ? 'Country' : c.k==='wine_type' ? 'Type' : c.k==='pick' ? 'Personal pick' : c.k==='jr' ? 'Jancis Robinson' : c.label;
  }).concat(['Auction','Closes','Premium','To bid']).concat(state.view==='deals' ? ['Price basis','Link'] : ['Link']);
  function cell(r,c){
    if(c.k==='country') return r._country;
    if(c.k==='wine_type') return wtLabel(r.wine_type);
    if(c.k==='pick') return r.personal_pick ? (r.pick_level==='similar'?'Similar: ':'Loved: ')+r.pick_reason : '';
    if(c.k==='jr') return r.jr16 ? jrText(r) : '';
    if(c.k==='pct_below') return r.pct_below==null?'':(Math.round(r.pct_below*1000)/10)+'%';
    if(c.k==='reserve') return r.reserve==null?'':r.reserve;
    if(c.k==='buyer_price') return r.buyer_price==null?'':r.buyer_price;
    if(c.k==='market') return r.market==null?'':r.market;
    if(c.k==='region') return lvl(r,1);
    if(c.k==='subregion') return lvl(r,2);
    if(c.k==='vintage') return r.vintage==null?'NV':r.vintage;
    if(c.k==='source') return r.source||'';
    return r[c.k]==null?'':r[c.k];
  }
  function q(s){ s = String(s==null?'':s); return /[",\n]/.test(s) ? '"'+s.replace(/"/g,'""')+'"' : s; }
  return [head.map(q).join(',')].concat(lastRows.map(function(r){
    return cols.map(function(c){ return q(cell(r,c)); }).concat([q(saleOf(r)), q(r.ends||''), Math.round(rateOf(r)*100)+'%', isMarked(r)?'yes':'']).concat(state.view==='deals' ? [isEst(r)?'Estimate (from memory)':'Sourced market price', link(r.id)] : [link(r.id)]).join(',');
  })).join('\r\n');
}
function toast(msg){
  var t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(t._t); t._t = setTimeout(function(){ t.classList.remove('on'); },2600);
}
function copyCsv(){
  var text = csv();
  var done = function(){ toast('Copied '+lastRows.length+' rows as CSV'); };
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(text).then(done, function(){ downloadCsv(text); });
  } else downloadCsv(text);
}
function downloadCsv(text){
  var blob = new Blob([text],{type:'text/csv'});
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'winebid-'+(P.auction_date||'export')+'-'+state.view+'.csv';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(a.href); },1000);
  toast('Clipboard blocked — downloaded the CSV instead');
}

/* ---------- render orchestration ---------- */
var railScroll = 0;
function render(opts){
  opts = opts||{};
  if(!opts.keepRail){
    railScroll = document.getElementById('rail').scrollTop;
    buildRail();
    document.getElementById('rail').scrollTop = railScroll;
  }
  buildQuick(); buildChips(); buildSummary(); buildTable(); writeHash();
}

/* ---------- events ---------- */
document.getElementById('railBody').addEventListener('change', function(e){
  var t = e.target;
  if(t.dataset.facet){
    var k = t.dataset.facet, v = t.value, arr = state.sel[k], i = arr.indexOf(v);
    if(t.checked){ if(i<0) arr.push(v); } else if(i>=0) arr.splice(i,1);
    if(k==='country') state.sel.region = state.sel.region.filter(function(x){
      return VIEWS[state.view].rows.some(function(r){ return lvl(r,1)===x && (!state.sel.country.length || state.sel.country.indexOf(r.country_code)>=0); });
    });
    if(k==='country'||k==='region') state.sel.subregion = state.sel.subregion.filter(function(x){
      return VIEWS[state.view].rows.some(function(r){
        return lvl(r,2)===x &&
          (!state.sel.country.length || state.sel.country.indexOf(r.country_code)>=0) &&
          (!state.sel.region.length || state.sel.region.indexOf(lvl(r,1))>=0);
      });
    });
    render();
  } else if(t.id==='fStandouts'){ state.standouts = t.checked; render(); }
  else if(t.id==='fPicks'){ state.picks = t.checked; render(); }
  else if(t.id==='fNoEst'){ state.noEst = t.checked; render(); }
});

document.getElementById('railBody').addEventListener('input', function(e){
  var t = e.target;
  if(!t.dataset.range) return;
  var k = t.dataset.range, b = bound(k), cur = rngOf(k).slice();
  var v = Number(t.value);
  if(t.dataset.side==='lo') cur[0] = Math.min(v, cur[1]);
  else cur[1] = Math.max(v, cur[0]);
  state.rng[k] = cur;
  /* update the visual track without rebuilding the rail (keeps the thumb grabbed) */
  var box = t.closest('.fgroup');
  var span = (b[1]-b[0])||1;
  box.querySelector('.fill').style.left = ((cur[0]-b[0])/span*100)+'%';
  box.querySelector('.fill').style.right = (100-(cur[1]-b[0])/span*100)+'%';
  var vals = box.querySelectorAll('.vals span');
  vals[0].textContent = RANGES[k].fmt(cur[0]); vals[1].textContent = RANGES[k].fmt(cur[1]);
  var hist = box.querySelectorAll('.hist span');
  if(hist.length){
    for(var i=0;i<hist.length;i++){
      var lo = b[0]+span*i/hist.length, hi = b[0]+span*(i+1)/hist.length;
      hist[i].classList.toggle('on', hi>=cur[0] && lo<=cur[1]);
    }
  }
  buildQuick(); buildChips(); buildSummary(); buildTable(); writeHash();
});
document.getElementById('railBody').addEventListener('change', function(e){
  if(e.target.dataset.range) render();
});

document.getElementById('railBody').addEventListener('toggle', function(e){
  var d = e.target.dataset, k = d.facet || d.range || d.list;
  if(k) OPEN[k] = e.target.open;
}, true);

document.getElementById('quick').addEventListener('click', function(e){
  if(e.target.closest('button[data-share]')){
    var url = marksLink(), ok = function(){ toast('Copied a link with your marks'); };
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(ok, function(){ prompt('Copy this link', url); });
    else prompt('Copy this link', url);
    return;
  }
  var b = e.target.closest('button[data-quick]'); if(!b) return;
  var p = b.dataset.quick.split('|');
  if(p[0]==='picks') state.picks = !state.picks;
  else if(p[0]==='marked') state.marked = !state.marked;
  else {
    var arr = state.sel[p[0]], i = arr.indexOf(p[1]);
    if(i>=0) arr.splice(i,1); else arr.push(p[1]);
  }
  render();
  var again = document.querySelector('[data-quick="'+b.dataset.quick+'"]');
  if(again) again.focus({preventScroll:true});
});

/* ---------- lot details (list layout) ---------- */
function sheetHtml(r){
  var rows = [];
  function add(k,v){ if(v) rows.push('<dt>'+k+'</dt><dd>'+v+'</dd>'); }
  add('Opening bid', usd(r.reserve)+(r.buyer_price!=null ? ', '+usd(r.buyer_price)+' with '+Math.round(rateOf(r)*100)+'% premium' : ''));
  add('Auction', esc(saleNote(r)));
  add('Quantity', r.qty>1 ? r.qty+' available' : '');
  add('Condition', esc(r.condition) || 'No issues listed');
  if(r.market!=null) add('Market price', usd(r.market)+(isEst(r)?', estimated':'')+'<br><span class="small">'+esc(r.source)+'</span>');
  if(r.jr16) add('Critic', 'Jancis Robinson, '+(r.jr_score ? esc(r.jr_score)+' out of 20' : '16 or higher'));
  if(r.personal_pick) add('Your star', esc(r.pick_reason));
  return '<div class="sheet"><dl>'+rows.join('')+'</dl>'+
    '<div class="go"><a class="solid" href="'+link(r.id)+'" target="_blank" rel="noopener noreferrer">Open lot on WineBid</a>'+
    '<a class="ghost" href="'+esc(ctLink(r))+'" target="_blank" rel="noopener noreferrer">Find on CellarTracker</a>'+markBtn(r,true)+'</div></div>';
}
document.getElementById('body').addEventListener('click', function(e){
  var mb = e.target.closest('button[data-mark]');
  if(mb){
    var mr = DEALS.concat(UNVAL).filter(function(x){ return String(x.id)===mb.dataset.mark; })[0];
    setMark(mr, !isMarked(mr));
    if(state.marked){ render(); return; }
    document.querySelectorAll('button[data-mark="'+mb.dataset.mark+'"]').forEach(function(x){
      x.outerHTML = markBtn(mr, x.classList.contains('markbtn'));
    });
    buildQuick();
    return;
  }
  if(e.target.closest('a,.sheet')) return;
  var tr = e.target.closest('tr'), btn = tr && tr.querySelector('.more');
  if(!btn || (e.target!==btn && btn.offsetParent===null)) return;   /* table layout: nothing to open */
  var on = tr.classList.toggle('open');
  btn.setAttribute('aria-expanded', String(on));
  var sheet = tr.querySelector('.sheet');
  if(sheet) sheet.remove();
  if(on){
    var r = lastRows.filter(function(x){ return String(x.id)===tr.dataset.id; })[0];
    btn.insertAdjacentHTML('afterend', sheetHtml(r));
  }
});

document.getElementById('head').addEventListener('click', function(e){
  var th = e.target.closest('th'); if(!th || !th.dataset.col) return;
  var k = th.dataset.col;
  var col = VIEWS[state.view].cols.filter(function(c){return c.k===k;})[0];
  if(state.sort.col===k) state.sort.dir *= -1;
  else state.sort = {col:k, dir:(col.type==='text'?1:-1)};
  buildTable(); writeHash();
});

document.getElementById('mobileSort').addEventListener('change', function(e){
  var parts = e.target.value.split(':');
  state.sort = {col:parts[0], dir:Number(parts[1])};
  buildTable(); writeHash();
});

document.getElementById('chips').addEventListener('click', function(e){
  var b = e.target.closest('button[data-chip]'); if(!b) return;
  var kind = b.dataset.chip, arg = b.dataset.arg;
  if(kind==='q'){ state.q=''; document.getElementById('q').value=''; }
  else if(kind==='facet'){ var p = arg.split('|'); var k=p[0], v=p.slice(1).join('|');
    state.sel[k] = state.sel[k].filter(function(x){return x!==v;}); }
  else if(kind==='range') delete state.rng[arg];
  else if(kind==='standouts') state.standouts=false;
  else if(kind==='noest') state.noEst=false;
  render();
});

var qt;
document.getElementById('q').addEventListener('input', function(e){
  clearTimeout(qt); var v = e.target.value;
  qt = setTimeout(function(){ state.q = v; render(); },140);
});

Array.prototype.forEach.call(document.querySelectorAll('.views button'), function(btn){
  btn.addEventListener('click', function(){
    if(state.view===btn.dataset.view) return;
    state.view = btn.dataset.view;
    Array.prototype.forEach.call(document.querySelectorAll('.views button'), function(b){
      b.setAttribute('aria-selected', String(b===btn));
    });
    state.sort = Object.assign({}, VIEWS[state.view].defaultSort);
    render();
  });
});

function clearAll(){
  Object.keys(state.sel).forEach(function(k){ state.sel[k] = []; });
  state.rng = {}; state.q = ''; state.standouts = false; state.picks = false; state.marked = false; state.noEst = false;
  document.getElementById('q').value = '';
  render();
}
document.getElementById('btnClear').addEventListener('click', clearAll);
document.getElementById('btnClear2').addEventListener('click', clearAll);
document.getElementById('btnCsv').addEventListener('click', copyCsv);

/* Below 1180px the rail is a bottom sheet (see template.html); above it the
   rail is always on the page and none of this shows. setRail() is the one
   place that opens or closes it. */
function setRail(on){
  document.getElementById('rail').classList.toggle('open', on);
  document.getElementById('railBackdrop').classList.toggle('open', on);
  document.body.classList.toggle('no-scroll', on);
  document.querySelectorAll('.railToggleBtn').forEach(function(b){
    b.setAttribute('aria-expanded', String(on));
  });
  if(on) document.getElementById('railClose').focus({preventScroll:true});
}
function toggleRail(){
  setRail(!document.getElementById('rail').classList.contains('open'));
}
Array.prototype.forEach.call(document.querySelectorAll('.railToggleBtn'), function(btn){
  btn.addEventListener('click', toggleRail);
});
document.getElementById('railClose').addEventListener('click', function(){ setRail(false); });
document.getElementById('railDone').addEventListener('click', function(){ setRail(false); });
document.getElementById('railBackdrop').addEventListener('click', function(){ setRail(false); });
document.addEventListener('keydown', function(e){
  if(e.key==='Escape' && document.getElementById('rail').classList.contains('open')) setRail(false);
});

/* ---------- boot ---------- */
computeBounds();
readHash();
document.getElementById('auctionLabel').textContent =
  P.auction_date ? 'Ends '+new Date(P.auction_date+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'}) : '';
document.getElementById('views').hidden = !UNVAL.length;
document.title = 'WineBid Scout'+(P.auction_date?' — '+P.auction_date:'');
if(P.sample) document.getElementById('sampleBanner').hidden = false;
document.getElementById('q').value = state.q;
Array.prototype.forEach.call(document.querySelectorAll('.views button'), function(b){
  b.setAttribute('aria-selected', String(b.dataset.view===state.view));
});
if(!VIEWS[state.view].cols.some(function(c){return c.k===state.sort.col;}))
  state.sort = Object.assign({}, VIEWS[state.view].defaultSort);
buildFunnel();
render();
})();
