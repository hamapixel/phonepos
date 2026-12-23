import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, ArrowDownLeft, ArrowRight, Banknote, Barcode, Box, Boxes, Check,
  ChevronDown, ChevronRight, CircleAlert, ClipboardCheck, CreditCard, LayoutDashboard,
  Eye, EyeOff, LogOut, Menu, Minus, Moon, PackagePlus, Plus, Printer, ReceiptText, RefreshCw, Pencil, FileText,
  ScanLine, Search, Settings, ShieldCheck, ShoppingBag, ShoppingCart, Smartphone,
  Sun, Trash2, UserRound, Users, Wallet, Wifi, WifiOff, X,
} from 'lucide-react'
import Scanner from './components/Scanner'
import ProfilePage from './components/ProfilePage'
import ClientAccount from './components/ClientAccount'
import InvoiceDetail from './components/InvoiceDetail'
import SyncCenter, { ProvisionalReceipt } from './components/SyncCenter'
import { availableAfterLocalReservations, cacheCatalog, cachedCatalog, cacheClients, cachedClients, listOperations, queueSale, syncLocalSales } from './offline'
import type { LocalOperation, LocalSalePayload, SyncOutcome } from './offline'
import { api, auth, dateTime, json, money, unwrap } from './api'
import type { CartItem, CatalogItem, Client, Dashboard, Page, Phone, Product, Sale, Shop, User } from './types'

const pages: {id: Page; name: string; icon: typeof ShoppingBag}[] = [
  {id: 'dashboard', name: 'Tableau de bord', icon: LayoutDashboard},
  {id: 'pos', name: 'Caisse POS', icon: ShoppingCart},
  {id: 'stock', name: 'Produits & stock', icon: Boxes},
  {id: 'clients', name: 'Clients', icon: Users},
  {id: 'sales', name: 'Factures & ventes', icon: ReceiptText},
  {id: 'sync', name: 'Synchronisation', icon: RefreshCw},
  {id: 'settings', name: 'Paramètres', icon: Settings},
  {id: 'profile', name: 'Mon profil', icon: UserRound},
]
const defaultShop: Shop = {name:'FoniSugu',phone:'',address:'',footer:'Merci pour votre confiance !'}
type Notify = (message: string, danger?: boolean) => void

function Logo({compact = false}: {compact?: boolean}) {
  return <div className="brand"><div className="brand-symbol"><ScanLine size={27} strokeWidth={2.5}/><Smartphone size={15} className="brand-phone"/></div>
    {!compact && <div className="brand-words"><strong>FoniSugu</strong><span>PHONEPOS</span></div>}</div>
}

function Login({onSuccess}: {onSuccess:(user:User)=>void}) {
  const [username,setUsername] = useState('')
  const [password,setPassword] = useState('')
  const [showPassword,setShowPassword] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function submit(e:React.FormEvent) {
    e.preventDefault();setBusy(true);setError('')
    try {
      const result = await api<{token:string;user:User}>('/auth/login/', json({username,password}))
      auth.setToken(result.token); onSuccess(result.user)
    } catch(err) {setError((err as Error).message)} finally {setBusy(false)}
  }
  return <div className="login-page"><div className="login-art" aria-hidden="true"><div className="art-ring r1"/><div className="art-ring r2"/>
    <div className="art-phone"><div className="art-notch"/><div className="art-content"><ScanLine size={70}/><span>Scan · Vendre · Gérer</span></div></div>
    <div className="art-float float-top"><ShieldCheck size={20}/> <span>Stock par IMEI</span></div>
    <div className="art-float float-bottom"><Check size={20}/> <span>Vente sécurisée</span></div>
    <div className="art-caption"><p>Une caisse qui va à l’essentiel.</p><span>Rapide. Précise. Élégante.</span></div>
  </div><div className="login-form-area"><div className="login-box"><Logo/><div className="login-heading"><span className="eyebrow">Bienvenue</span><h1>Content de vous revoir.</h1><p>Connectez-vous pour accéder à votre boutique.</p></div>
    <form onSubmit={submit} className="login-form"><label>Identifiant<input required autoComplete="username" placeholder="Votre identifiant" value={username} onChange={e=>setUsername(e.target.value)}/></label>
      <label>Mot de passe<div className="login-password-control">
        <input required type={showPassword?'text':'password'} autoComplete="current-password" placeholder="••••••••"
          value={password} onChange={e=>setPassword(e.target.value)}/>
        <button type="button" className="password-eye" aria-pressed={showPassword}
          aria-label={showPassword?'Masquer le mot de passe':'Afficher le mot de passe'}
          onClick={()=>setShowPassword(x=>!x)} title={showPassword?'Masquer':'Afficher'}>
          {showPassword?<EyeOff size={20}/>:<Eye size={20}/>}
        </button></div></label>
      {error && <div className="notice danger"><CircleAlert size={17}/>{error}</div>}
      <button className="btn primary login-submit" disabled={busy}>{busy?'Connexion…':'Se connecter'} <ArrowRight size={18}/></button></form>
    <p className="login-foot">© 2026 FoniSugu · Votre commerce, mieux organisé.</p>
  </div></div></div>
}

function Receipt({sale,shop,onClose}: {sale:Sale;shop:Shop;onClose:()=>void}) {
  return <div className="overlay receipt-overlay" role="dialog" aria-modal="true" aria-label="Facture">
    <div className="receipt-dialog"><div className="modal-head receipt-controls"><h2>Facture {sale.invoice_number}</h2><div className="hstack"><button className="btn primary" onClick={()=>window.print()}><Printer size={17}/> Imprimer</button><button className="icon-button" onClick={onClose} aria-label="Fermer"><X size={20}/></button></div></div>
      <div className="receipt-paper"><div className="receipt-header">
        {shop.logo ? <img className="receipt-logo" src={shop.logo} alt="Logo boutique"/> : <div className="receipt-monogram"><Smartphone size={24}/></div>}
        <h2>{shop.name}</h2><p>{shop.address}</p><p>{shop.phone}</p>
      </div><div className="receipt-title"><strong>FACTURE DE VENTE</strong><span>{sale.invoice_number}</span></div>
      <div className="receipt-info"><div><small>Client</small><b>{sale.client_name || 'Client comptoir'}</b></div><div><small>Date</small><b>{dateTime(sale.created_at)}</b></div><div><small>Vendeur</small><b>{sale.cashier_name}</b></div></div>
      <table className="receipt-table"><thead><tr><th>Article</th><th>Qté</th><th>PU</th><th>Montant</th></tr></thead><tbody>
        {sale.lines.map((line,i)=><tr key={i}><td><strong>{line.description}</strong>{line.imei && <small>IMEI : {line.imei} · {line.condition}</small>}</td><td>{line.quantity}</td><td>{money(line.unit_price)}</td><td>{money(line.line_total)}</td></tr>)}
      </tbody></table><div className="receipt-totals"><div><span>Sous-total</span><strong>{money(sale.subtotal)}</strong></div><div><span>Remise</span><strong>{money(sale.discount)}</strong></div><div className="receipt-grand"><span>TOTAL</span><strong>{money(sale.total)}</strong></div><div><span>Montant reçu</span><strong>{money(sale.amount_paid)}</strong></div><div><span>Reste à payer</span><strong>{money(sale.balance)}</strong></div></div>
      <div className="receipt-footer">{shop.footer || 'Merci pour votre confiance !'}<small>Facture générée par FoniSugu PhonePOS</small></div></div>
    </div>
  </div>
}

function DashboardPage({data,onGo}: {data:Dashboard|null;onGo:(page:Page)=>void}) {
  const cards = [
    {label:'Chiffre d’affaires du jour',value:money(data?.revenue_today||0),icon:Wallet,style:'blue'},
    {label:'Encaissements du jour',value:money(data?.collected_today||0),icon:Banknote,style:'green'},
    {label:'Créances en cours',value:money(data?.outstanding||0),icon:CreditCard,style:'amber'},
    {label:'Ventes aujourd’hui',value:String(data?.sales_count||0),icon:ShoppingBag,style:'purple'},
  ]
  return <div className="page-section"><div className="page-head"><div><span className="eyebrow">Vue d’ensemble</span><h1>Tableau de bord</h1><p>Vos indicateurs commerciaux en un coup d’œil.</p></div><button className="btn primary" onClick={()=>onGo('pos')}><Plus size={18}/> Nouvelle vente</button></div>
    <div className="stats-grid">{cards.map(card=><div className="stat-card" key={card.label}><div className={`stat-icon ${card.style}`}><card.icon size={22}/></div><div className="stat-label">{card.label}</div><strong>{card.value}</strong><div className="stat-hint">Données confirmées par le serveur</div></div>)}</div>
    <div className="dash-row"><div className="panel welcome-panel"><span className="eyebrow">Votre activité</span><h2>Tout est prêt pour la prochaine vente.</h2><p>Retrouvez un appareil par son IMEI, ajoutez vos accessoires, encaissez et imprimez une facture.</p><button className="btn white" onClick={()=>onGo('pos')}>Accéder à la caisse <ArrowRight size={18}/></button><div className="welcome-decoration"><Smartphone size={125} strokeWidth={1}/></div></div>
      <div className="panel stock-health"><h2>État du stock</h2><div className="health-row"><div className="health-icon"><Smartphone size={22}/></div><div>Téléphones disponibles<small>Prêts à vendre</small></div><strong>{data?.phones_available||0}</strong></div>
        <div className="health-row"><div className="health-icon warn"><Box size={22}/></div><div>Accessoires en alerte<small>À réapprovisionner</small></div><strong>{data?.accessories_low||0}</strong></div>
        <div className="health-row"><div className="health-icon"><ShoppingBag size={22}/></div><div>Téléphones vendus aujourd’hui<small>Unités individuelles</small></div><strong>{data?.phones_sold_today||0}</strong></div>
        <button className="btn secondary full" onClick={()=>onGo('stock')}>Consulter le stock <ChevronRight size={16}/></button>
      </div></div>
  </div>
}

function POSPage({clients,onSold,onLocalSale,notify,userId}: {clients:Client[];onSold:(sale:Sale)=>void;onLocalSale:(op:LocalOperation)=>void;notify:Notify;userId:number}) {
  const [query,setQuery] = useState('')
  const [items,setItems] = useState<CatalogItem[]>([])
  const [kind,setKind] = useState<'all'|'phone'|'accessory'>('all')
  const [cart,setCart] = useState<CartItem[]>([])
  const [client,setClient] = useState('')
  const [discount,setDiscount] = useState('0')
  const [payMode,setPayMode] = useState<'full'|'partial'|'credit'>('full')
  const [partial,setPartial] = useState('')
  const [method,setMethod] = useState('cash')
  const [scanner,setScanner] = useState(false)
  const [busy,setBusy] = useState(false)
  const [mobileCart,setMobileCart] = useState(false)
  const pendingKey = useRef<string|null>(null)

  const search=useCallback(async (q:string):Promise<CatalogItem[]> => {
    let source: CatalogItem[] = []
    try {
      if (!navigator.onLine) throw new TypeError('Hors connexion')
      source=await api<CatalogItem[]>('/catalog/?q='+encodeURIComponent(q))
      if(!q) await cacheCatalog(userId,source)
    } catch(error) {
      source=await cachedCatalog(userId)
      if(!source.length) throw new Error('Catalogue local vide. Ouvrez la caisse au moins une fois avec connexion.')
      const needle=q.toLowerCase().trim()
      if(needle) source=source.filter(x=>[x.name,x.detail,x.code].some(v=>v.toLowerCase().includes(needle)))
    }
    const result=availableAfterLocalReservations(source,await listOperations(userId))
    setItems(result)
    return result
  },[userId])
  useEffect(()=>{const t=setTimeout(()=>{void search(query).catch(e=>notify((e as Error).message,true))},220);return()=>clearTimeout(t)},[search,query,notify])
  useEffect(()=>{const update=()=>{void search(query).catch(()=>{})};window.addEventListener('fonisugu:outbox',update);return()=>window.removeEventListener('fonisugu:outbox',update)},[search,query])
  const filtered = items.filter(item=>kind==='all'||item.kind===kind)
  const subtotal = cart.reduce((sum,item)=>sum+item.price*item.quantity,0)
  const safeDiscount = Math.max(0,Number(discount)||0)
  const total = Math.max(0,subtotal-safeDiscount)
  const paid = payMode==='full' ? total : payMode==='credit'?0:Number(partial)||0
  const balance = total-paid

  function add(item:CatalogItem) {
    pendingKey.current=null
    setCart(prev=>{
      const found=prev.find(x=>x.key===item.key)
      if(found){if(item.kind==='phone'||found.quantity>=item.stock){notify('Quantité maximale atteinte.',true);return prev}return prev.map(x=>x.key===item.key?{...x,quantity:x.quantity+1}:x)}
      return [...prev,{...item,quantity:1}]
    })
    notify(`${item.name} ajouté au panier`)
  }
  function quantity(key:string,delta:number) {pendingKey.current=null;setCart(prev=>prev.map(x=>x.key===key?{...x,quantity:Math.min(x.stock,Math.max(1,x.quantity+delta))}:x))}
  function remove(key:string){pendingKey.current=null;setCart(prev=>prev.filter(x=>x.key!==key))}
  async function read(code:string){
    setScanner(false);setQuery(code)
    try{const results=await search(code);const match=results.find(x=>x.code===code)
      if(match)add(match);else notify('Recherche effectuée : vérifiez les résultats.',true)
    }catch(e){notify((e as Error).message,true)}
  }

  async function checkout(){
    if(!cart.length){notify('Ajoutez un produit.',true);return}
    if(!Number.isInteger(safeDiscount)||safeDiscount>subtotal||!Number.isInteger(paid)||paid<0||paid>total){notify('Remise ou versement invalide.',true);return}
    if(balance>0&&!client){notify('Sélectionnez un client pour enregistrer le reliquat.',true);return}
    const key=pendingKey.current||crypto.randomUUID();pendingKey.current=key
    const payload:LocalSalePayload={
      idempotency_key:key,client:client?Number(client):null,discount:safeDiscount,
      amount_paid:paid,expected_total:total,method,items:cart.map(x=>({product_id:x.product_id,phone_unit_id:x.phone_unit_id,quantity:x.quantity}))
    }
    setBusy(true)
    try{
      let sale:Sale|null=null
      let localMode=!navigator.onLine
      if(!localMode) {
        try {sale=await api<Sale>('/sales/',json(payload))}
        catch(error) {
          if(error instanceof TypeError) localMode=true
          else throw error
        }
      }
      if(localMode) {
        const clientName=clients.find(c=>String(c.id)===client)?.name||'Client comptoir'
        const operation=await queueSale(userId,payload,cart,total,clientName)
        onLocalSale(operation)
        notify('Vente provisoire enregistrée sur cet appareil. Synchronisation obligatoire.')
        window.dispatchEvent(new Event('fonisugu:outbox'))
      } else if(sale) {
        onSold(sale)
        notify('Vente '+sale.invoice_number+' enregistrée.')
      }
      pendingKey.current=null;setCart([]);setDiscount('0');setPartial('');setClient('');setPayMode('full');setMobileCart(false)
      await search(query)
    }catch(e){notify((e as Error).message,true)}
    finally{setBusy(false)}
  }

  const cartPanel = <aside className={`pos-cart panel ${mobileCart?'cart-open':''}`}><div className="cart-heading"><div><span className="eyebrow">Encaissement</span><h2>Panier <span className="count-pill">{cart.reduce((n,x)=>n+x.quantity,0)}</span></h2></div><button className="icon-button cart-close" onClick={()=>setMobileCart(false)} aria-label="Fermer le panier"><X size={19}/></button></div>
    <div className="cart-items">{cart.length===0?<div className="cart-empty"><ShoppingCart size={34}/><strong>Votre panier est vide</strong><p>Ajoutez un article ou scannez un IMEI.</p></div>:cart.map(item=><div className="cart-line" key={item.key}><div className="cart-item-icon">{item.kind==='phone'?<Smartphone size={19}/>:<Box size={19}/>}</div><div className="cart-line-main"><strong>{item.name}</strong><small>{item.kind==='phone'?`IMEI : ${item.code}`:'Accessoire'}</small><span>{money(item.price*item.quantity)}</span></div><div className="cart-tools">{item.kind==='accessory'&&<div className="stepper"><button aria-label="Réduire" onClick={()=>quantity(item.key,-1)}><Minus size={13}/></button><b>{item.quantity}</b><button aria-label="Augmenter" onClick={()=>quantity(item.key,1)}><Plus size={13}/></button></div>}<button className="delete-button" onClick={()=>remove(item.key)} aria-label="Retirer"><Trash2 size={16}/></button></div></div>)}</div>
    <div className="checkout"><label className="field-label">Client</label><select value={client} onChange={e=>{setClient(e.target.value);pendingKey.current=null}}><option value="">Client comptoir</option>{clients.map(c=><option key={c.id} value={c.id}>{c.name} {c.phone?`(${c.phone})`:''}</option>)}</select>
      <div className="total-line"><span>Sous-total</span><b>{money(subtotal)}</b></div><div className="total-line"><label htmlFor="discount">Remise (FCFA)</label><input id="discount" type="number" min="0" max={subtotal} step="1" value={discount} onChange={e=>{setDiscount(e.target.value);pendingKey.current=null}}/></div>
      <div className="grand-total"><span>Total à payer</span><strong>{money(total)}</strong></div>
      <div className="payment-tabs">{(['full','partial','credit'] as const).map(x=><button key={x} className={payMode===x?'selected':''} onClick={()=>{setPayMode(x);pendingKey.current=null}}>{x==='full'?'Comptant':x==='partial'?'Partiel':'Crédit'}</button>)}</div>
      {payMode==='partial'&&<label className="field-label">Montant versé<input type="number" min="0" max={total} step="1" value={partial} onChange={e=>{setPartial(e.target.value);pendingKey.current=null}} placeholder="Montant reçu en FCFA"/></label>}
      {payMode!=='credit'&&<label className="field-label">Moyen de paiement<select value={method} onChange={e=>setMethod(e.target.value)}><option value="cash">Espèces</option><option value="mobile">Mobile Money</option><option value="other">Autre</option></select></label>}
      <div className="total-line remaining"><span>Reste à payer</span><strong>{money(Math.max(0,balance))}</strong></div>
      <button className="btn primary full checkout-button" disabled={busy||!cart.length} onClick={()=>void checkout()}><ShieldCheck size={20}/>{busy?'Validation…':'Valider la vente'} <ArrowRight size={17}/></button><p className="small muted center">Hors ligne : justificatif provisoire, stock serveur modifié après synchronisation.</p>
    </div></aside>

  return <div className="page-section pos-page"><div className="page-head"><div><span className="eyebrow">Espace de vente</span><h1>Caisse POS</h1><p>Scannez, ajoutez, encaissez. C’est tout.</p></div><div className="head-actions"><span className="soft-chip"><ShieldCheck size={16}/> Vente sécurisée</span></div></div>
    <div className="pos-layout"><main className="pos-products"><div className="search-panel"><Search size={20}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Rechercher un téléphone, IMEI ou code-barres…" aria-label="Rechercher un article"/><button className="btn scan-btn" onClick={()=>setScanner(true)}><ScanLine size={19}/><span>Scanner</span></button></div>
      <div className="catalog-header"><div className="category-tabs"><button className={kind==='all'?'active':''} onClick={()=>setKind('all')}>Tous</button><button className={kind==='phone'?'active':''} onClick={()=>setKind('phone')}><Smartphone size={15}/> Téléphones</button><button className={kind==='accessory'?'active':''} onClick={()=>setKind('accessory')}><Box size={15}/> Accessoires</button></div><span className="muted small">{filtered.length} résultat(s)</span></div>
      {filtered.length?<div className="catalog-grid">{filtered.map(item=><button className="catalog-card" key={item.key} onClick={()=>add(item)}><div className={`product-icon ${item.kind}`}>
        {item.kind==='phone'?<Smartphone size={35} strokeWidth={1.5}/>:<Boxes size={35} strokeWidth={1.5}/>}</div><div className="catalog-body"><span className="catalog-type">{item.kind==='phone'?'Téléphone':'Accessoire'} · {item.stock} disponible{item.stock>1?'s':''}</span><strong title={item.name}>{item.name}</strong><small title={item.detail}>{item.detail}</small><div className="catalog-bottom"><b>{money(item.price)}</b><span className="round-plus"><Plus size={17}/></span></div></div></button>)}</div>:<div className="empty-state"><Search size={31}/><h3>Aucun produit disponible</h3><p>Essayez un autre terme ou ajoutez des articles dans le stock.</p></div>}
    </main>{cartPanel}</div>
    <button className="mobile-cart-button" onClick={()=>setMobileCart(true)}><ShoppingCart size={20}/><span>Panier ({cart.length})</span><strong>{money(total)}</strong></button>
    {mobileCart&&<button className="mobile-cart-shade" onClick={()=>setMobileCart(false)} aria-label="Fermer le panier"/>}
    {scanner&&<Scanner onRead={code=>void read(code)} onClose={()=>setScanner(false)}/>}
  </div>
}

function StockPage({products,phones,onRefresh,notify,owner}: {products:Product[];phones:Phone[];onRefresh:()=>Promise<void>;notify:Notify;owner:boolean}) {
  const [mode,setMode]=useState<'product'|'edit'|'detail'|'unit'|'inspect'|'adjust'|null>(null)
  const emptyProductForm = {kind:'phone',name:'',brand:'',model:'',storage:'',color:'',barcode:'',active:'true',min_stock:'3',sale_price:'',purchase_price:'0',stock_quantity:'0',condition:'new',product:'',imei1:'',imei2:'',battery_health:'',original_screen:'true',inspection_notes:'',delta:'',reason:''}
  const [form,setForm]=useState<Record<string,string>>(emptyProductForm)
  const [scanField,setScanField]=useState<'imei1'|'imei2'|null>(null)
  const [selected,setSelected]=useState<Phone|null>(null)
  const [adjustProduct,setAdjustProduct]=useState<Product|null>(null)
  const [editingProduct,setEditingProduct]=useState<Product|null>(null)
  const [busy,setBusy]=useState(false)
  const update=(field:string,value:string)=>setForm(x=>({...x,[field]:value}))
  const phoneProducts=products.filter(x=>x.kind==='phone')
  const phoneLabel=[form.brand.trim(),form.model.trim(),form.storage.trim(),form.color.trim()].filter(Boolean).join(' · ')
  function openEdit(product:Product){
    setEditingProduct(product)
    setForm({...emptyProductForm,kind:product.kind,name:product.name,brand:product.brand||'',model:product.model||'',storage:product.storage||'',color:product.color||'',barcode:product.barcode||'',active:String(product.active),min_stock:String(product.min_stock),sale_price:product.sale_price,purchase_price:product.purchase_price||'0',condition:product.condition,stock_quantity:String(product.stock_quantity)})
    setMode('edit')
  }
  function openDetail(product:Product){setEditingProduct(product);setMode('detail')}
  function openUnit(productId?:number) {
    setForm(x=>({...x,product:String(productId ?? phoneProducts[0]?.id ?? ''),imei1:'',imei2:''}))
    setMode('unit')
  }
  async function submit(e:React.FormEvent) {
    e.preventDefault();setBusy(true)
    try {
      if(mode==='product'||mode==='edit') {
        const edit=mode==='edit', phone=form.kind==='phone'
        const title=phone?([form.brand.trim(),form.model.trim(),form.storage.trim(),form.color.trim()].filter(Boolean).join(' · ')||editingProduct?.name||''):form.name.trim()
        if(!title){notify('Désignation obligatoire.',true);return}
        const values={
          name:title,brand:phone?form.brand.trim():'',model:phone?form.model.trim():'',
          storage:phone?form.storage.trim():'',color:phone?form.color.trim():'',
          condition:phone?form.condition:'new',barcode:phone?null:(form.barcode.trim()||null),
          active:form.active==='true',min_stock:Number(form.min_stock),
          sale_price:Number(form.sale_price),purchase_price:Number(form.purchase_price),
        }
        if(edit){
          if(!editingProduct){notify('Produit introuvable.',true);return}
          await api<Product>('/products/'+editingProduct.id+'/',{method:'PATCH',...json(values)})
          await onRefresh();setMode(null)
          notify('Produit modifié. Stocks et anciennes factures inchangés.')
        }else{
          const created=await api<Product>('/products/',json({...values,kind:form.kind,stock_quantity:phone?0:Number(form.stock_quantity)}))
          await onRefresh()
          if(phone){openUnit(created.id);notify('Modèle enregistré. Ajoutez son IMEI.')}
          else{setMode(null);notify('Accessoire enregistré.')}
        }
        return
      }
      if(mode==='unit') await api('/phones/',json({product:Number(form.product),imei1:form.imei1.trim(),imei2:form.imei2.trim()||null}))
      if(mode==='inspect'&&selected) await api('/phones/'+selected.id+'/inspect/',json({battery_health:Number(form.battery_health),original_screen:form.original_screen==='true',inspection_notes:form.inspection_notes}))
      if(mode==='adjust'&&adjustProduct) await api('/products/'+adjustProduct.id+'/stock/',json({delta:Number(form.delta),reason:form.reason}))
      await onRefresh()
      setMode(null)
      notify('Opération enregistrée.')
    } catch(err) {notify((err as Error).message,true)}
    finally {setBusy(false)}
  }
  function readStockImei(rawCode:string) {
    const code=rawCode.trim().replace(/[\s-]/g,'')
    if(!/^\d{15}$/.test(code)) {
      notify('Le code scanné doit contenir exactement 15 chiffres IMEI.',true)
      return
    }
    update(scanField||'imei1',code)
    setScanField(null)
    notify('IMEI détecté. Vérifiez-le avant enregistrement.')
  }
  function openInspect(unit:Phone){setSelected(unit);setForm(x=>({...x,battery_health:unit.battery_health?.toString()||'',original_screen:'true',inspection_notes:''}));setMode('inspect')}
  function openAdjust(product:Product){setAdjustProduct(product);setForm(x=>({...x,delta:'',reason:''}));setMode('adjust')}
  return <div className="page-section"><div className="page-head"><div><span className="eyebrow">Catalogue & inventaire</span><h1>Produits & stock</h1><p>Un IMEI par téléphone. Quantités contrôlées pour les accessoires.</p></div>{owner&&<div className="head-actions"><button className="btn secondary" onClick={()=>openUnit()} disabled={!phoneProducts.length}><ScanLine size={17}/> Ajouter un IMEI</button><button className="btn primary" onClick={()=>{setForm({...emptyProductForm});setMode('product')}}><Plus size={18}/> Nouveau produit</button></div>}</div>
    <div className="panel table-panel"><div className="table-title"><h2>Catalogue</h2><span className="muted">{products.length} références</span></div><div className="responsive-table desktop-data-table"><table><thead><tr><th>Produit</th><th>Type</th><th>Prix de vente</th><th>Disponible</th><th>Action</th></tr></thead><tbody>{products.map(p=><tr key={p.id}><td><strong>{p.name}</strong><small>{p.brand} {p.storage} {p.condition!=='new'?`· ${p.condition}`:''}</small></td><td><span className="tag">{p.kind==='phone'?'Téléphone':'Accessoire'}</span></td><td>{money(p.sale_price)}</td><td><span className={`qty-tag ${p.available_quantity===0?'zero':''}`}>{p.available_quantity}</span></td><td><div className="product-actions"><button type="button" className="btn tiny secondary" onClick={()=>openDetail(p)}><FileText size={14}/> Détails</button>{owner&&<><button type="button" className="btn tiny secondary" onClick={()=>openEdit(p)}><Pencil size={14}/> Modifier</button>{p.kind==='accessory'&&<button type="button" className="btn tiny secondary" onClick={()=>openAdjust(p)}>Ajuster stock</button>}</>}</div></td></tr>)}</tbody></table></div>
    <div className="mobile-data-cards">{products.map(p=><div className="mobile-data-card" key={p.id}>
      <div className="mobile-data-card-top"><strong>{p.name}</strong><span className="tag">{p.kind==='phone'?'Téléphone':'Accessoire'}</span></div>
      <span className="muted small">{[p.brand,p.model,p.storage,p.color].filter(Boolean).join(' · ')||'Référence produit'}</span>
      <div className="mobile-data-card-foot"><strong>{money(p.sale_price)}</strong><span>{p.available_quantity} disponible(s)</span></div>
      <div className="product-actions"><button type="button" className="btn tiny secondary" onClick={()=>openDetail(p)}><FileText size={14}/> Détails</button>
        {owner&&<><button type="button" className="btn tiny secondary" onClick={()=>openEdit(p)}><Pencil size={14}/> Modifier</button>
        {p.kind==='accessory'&&<button type="button" className="btn tiny secondary" onClick={()=>openAdjust(p)}>Ajuster stock</button>}</>}</div>
    </div>)}</div>
    {!products.length&&<div className="empty-state compact">Créez votre premier produit pour commencer.</div>}</div>
    <div className="panel table-panel"><div className="table-title"><h2>Appareils par IMEI</h2><span className="muted">{phones.length} appareils affichés</span></div><div className="responsive-table desktop-data-table"><table><thead><tr><th>Appareil</th><th>IMEI</th><th>État</th><th>Statut</th>{owner&&<th>Inspection</th>}</tr></thead><tbody>{phones.map(p=><tr key={p.id}><td><strong>{p.product_name}</strong></td><td className="mono">{p.imei1}</td><td>{p.condition}</td><td><span className={`status ${p.status==='available'?'good':p.status==='sold'?'neutral':'warn'}`}>{p.status==='available'?'Disponible':p.status==='sold'?'Vendu':p.status==='inspection'?'À inspecter':p.status}</span></td>{owner&&<td>{p.status==='inspection'&&<button className="btn tiny secondary" onClick={()=>openInspect(p)}><ClipboardCheck size={15}/> Inspecter</button>}</td>}</tr>)}</tbody></table></div>
    <div className="mobile-data-cards">{phones.map(u=><div key={u.id} className="mobile-data-card">
      <div className="mobile-data-card-top"><strong>{u.product_name}</strong><span className={`status ${u.status==='available'?'good':u.status==='sold'?'neutral':'warn'}`}>{u.status==='available'?'Disponible':u.status==='sold'?'Vendu':u.status==='inspection'?'À inspecter':u.status}</span></div>
      <span className="mono small">IMEI : {u.imei1}</span><div className="mobile-data-card-foot"><span>{u.condition}</span>
        {owner&&u.status==='inspection'&&<button className="btn tiny secondary" onClick={()=>openInspect(u)}><ClipboardCheck size={15}/> Inspecter</button>}</div>
    </div>)}</div>
    {!phones.length&&<div className="empty-state compact">Aucun téléphone enregistré.</div>}</div>
    {mode&&<div className="overlay" role="dialog" aria-modal="true"><div className={mode==='product'||mode==='edit'||mode==='detail' ? 'modal product-modal' : 'modal'}><div className="modal-head"><div><span className="eyebrow">Gestion du stock</span><h2>{mode==='product'?'Nouveau produit':mode==='edit'?'Modifier le produit':mode==='detail'?'Fiche du produit':mode==='unit'?'Ajouter un téléphone':mode==='inspect'?'Inspection de l’appareil':'Ajustement de stock'}</h2></div><button className="icon-button" onClick={()=>setMode(null)} aria-label="Fermer"><X size={20}/></button></div>{mode==='detail'?<div className="product-detail-view">
  <div className="product-detail-summary"><span className="eyebrow">{editingProduct?.kind==='phone'?'Téléphone':'Accessoire'}</span>
    <h3>{editingProduct?.name}</h3><span className={`status ${editingProduct?.active?'good':'neutral'}`}>{editingProduct?.active?'Actif':'Désactivé'}</span></div>
  <div className="product-detail-grid">
    <div><span>Prix d’achat</span><strong>{owner?money(editingProduct?.purchase_price||0):'Réservé au propriétaire'}</strong></div>
    <div><span>Prix de vente</span><strong>{money(editingProduct?.sale_price||0)}</strong></div>
    <div><span>Disponible</span><strong>{editingProduct?.available_quantity||0}</strong></div>
    <div><span>État</span><strong>{editingProduct?.condition==='new'?'Neuf':editingProduct?.condition==='used'?'Occasion':'Reconditionné'}</strong></div>
    <div><span>Marque</span><strong>{editingProduct?.brand||'—'}</strong></div>
    <div><span>Modèle</span><strong>{editingProduct?.model||'—'}</strong></div>
    <div><span>Stockage</span><strong>{editingProduct?.storage||'—'}</strong></div>
    <div><span>Couleur</span><strong>{editingProduct?.color||'—'}</strong></div>
  </div>
  {editingProduct?.kind==='phone'&&<div className="product-imei-list">
    <h3>Appareils par IMEI</h3>
    {phones.filter(u=>u.product===editingProduct.id).map(u=><div className="product-imei-row" key={u.id}><span className="mono">{u.imei1}</span><span className="status neutral">{u.status==='sold'?'Vendu':u.status==='available'?'Disponible':u.status}</span></div>)}
    {phones.filter(u=>u.product===editingProduct.id).length===0&&<p className="muted small">Aucun IMEI enregistré pour cette référence.</p>}
  </div>}
  {owner&&editingProduct&&<button className="btn primary full" type="button" onClick={()=>openEdit(editingProduct)}><Pencil size={17}/> Modifier le produit</button>}
</div>:<form onSubmit={e=>void submit(e)} className="form-stack">
      {(mode==='product'||mode==='edit')&&<>
        <label>Type de produit<select disabled={mode==='edit'} value={form.kind} onChange={e=>update('kind',e.target.value)}><option value="phone">Téléphone</option><option value="accessory">Accessoire</option></select></label>
        {form.kind==='phone'?<>
          <p className="form-step-hint"><Smartphone size={17}/> {mode==='edit'?'Modifiez les caractéristiques du modèle sans modifier ses IMEI.':'1. Identifiez le modèle ; l’IMEI de chaque appareil sera ajouté juste après.'}</p>
          <div className="form-grid">
            <label>Marque<input value={form.brand} onChange={e=>update('brand',e.target.value)} required={mode==='product'} maxLength={80} placeholder="Apple, Samsung, Xiaomi…"/></label>
            <label>Modèle<input value={form.model} onChange={e=>update('model',e.target.value)} required={mode==='product'} maxLength={100} placeholder="iPhone 13, Galaxy A54…"/></label>
            <label>Stockage<input value={form.storage} onChange={e=>update('storage',e.target.value)} maxLength={32} placeholder="128 Go, 256 Go…"/></label>
            <label>Couleur<input value={form.color} onChange={e=>update('color',e.target.value)} maxLength={40} placeholder="Noir, Bleu, Or…"/></label>
          </div>
          <div className="product-preview"><span>Aperçu de la référence</span><strong>{phoneLabel||editingProduct?.name||'Complétez la marque et le modèle'}</strong></div>
        </>:<label>Désignation<input value={form.name} onChange={e=>update('name',e.target.value)} required placeholder="Chargeur USB-C 20 W"/></label>}
        <div className="form-grid">
          <label>Prix d’achat (FCFA)<input type="number" min="0" step="1" required value={form.purchase_price} onChange={e=>update('purchase_price',e.target.value)}/></label>
          <label>Prix de vente (FCFA)<input type="number" min="0" step="1" required value={form.sale_price} onChange={e=>update('sale_price',e.target.value)}/></label>
        </div>
        {form.kind==='phone'
          ?<label>État<select disabled={mode==='edit'&&phones.some(u=>u.product===editingProduct?.id)} value={form.condition} onChange={e=>update('condition',e.target.value)}><option value="new">Neuf</option><option value="used">Occasion</option><option value="refurbished">Reconditionné</option></select></label>
          :<>{mode==='product'?<label>Quantité initiale<input type="number" min="0" step="1" value={form.stock_quantity} onChange={e=>update('stock_quantity',e.target.value)}/></label>
            :<p className="notice">Stock actuel : {editingProduct?.stock_quantity}. Utilisez « Ajuster stock » pour toute entrée ou sortie traçable.</p>}
            <label>Code-barres (facultatif)<input value={form.barcode} maxLength={80} onChange={e=>update('barcode',e.target.value)} placeholder="EAN ou référence"/></label>
          </>}
        <div className="form-grid">
          <label>Seuil d'alerte<input type="number" min="0" step="1" value={form.min_stock} onChange={e=>update('min_stock',e.target.value)}/></label>
          <label>Disponibilité<select value={form.active} onChange={e=>update('active',e.target.value)}><option value="true">Actif</option><option value="false">Désactivé</option></select></label>
        </div>
        {mode==='edit'&&form.kind==='phone'&&phones.some(u=>u.product===editingProduct?.id)&&<p className="notice">État du téléphone verrouillé lorsque des IMEI existent déjà. Les autres informations restent modifiables.</p>}
      </>}
      {mode==='unit'&&<>
        <p className="form-step-hint"><ScanLine size={17}/> 2. Scannez ou saisissez l’IMEI de cet appareil.</p>
        <label>Modèle<select required value={form.product} onChange={e=>update('product',e.target.value)}>{phoneProducts.map(p=><option value={p.id} key={p.id}>{p.name} · {p.condition}</option>)}</select></label>
        <div className="imei-input-group">
          <label>IMEI 1 (15 chiffres)<input required inputMode="numeric" pattern="[0-9]{15}" maxLength={15} value={form.imei1} onChange={e=>update('imei1',e.target.value)} placeholder="490154203237518"/></label>
          <button type="button" className="btn secondary scan-field-button" onClick={()=>setScanField('imei1')}><ScanLine size={18}/> Scanner</button>
        </div>
        <div className="imei-input-group">
          <label>IMEI 2 (facultatif)<input inputMode="numeric" pattern="[0-9]{15}" maxLength={15} value={form.imei2} onChange={e=>update('imei2',e.target.value)}/></label>
          <button type="button" className="btn secondary scan-field-button" onClick={()=>setScanField('imei2')}><ScanLine size={18}/> Scanner</button>
        </div>
        <p className="notice">Chaque appareil a sa propre fiche. Les téléphones d’occasion ou reconditionnés nécessitent une inspection validée avant la vente.</p>
      </>}
      {mode==='inspect'&&<><p className="notice">{selected?.product_name} · IMEI {selected?.imei1}</p><label>Santé de la batterie (%)<input type="number" min="0" max="100" step="1" required value={form.battery_health} onChange={e=>update('battery_health',e.target.value)}/></label><label>Écran d’origine ?<select value={form.original_screen} onChange={e=>update('original_screen',e.target.value)}><option value="true">Oui</option><option value="false">Non</option></select></label><label>Constats / défauts<textarea value={form.inspection_notes} onChange={e=>update('inspection_notes',e.target.value)} rows={3} placeholder="Résultat du contrôle"/></label></>}
      {mode==='adjust'&&<><p className="notice">{adjustProduct?.name} · Stock actuel : {adjustProduct?.stock_quantity}</p><label>Variation (+ entrée / − sortie)<input type="number" step="1" required value={form.delta} onChange={e=>update('delta',e.target.value)} placeholder="Ex. 10 ou -2"/></label><label>Motif<input required minLength={3} value={form.reason} onChange={e=>update('reason',e.target.value)} placeholder="Réapprovisionnement, inventaire…"/></label></>}
      <button className="btn primary full" type="submit" disabled={busy}>{busy?'Enregistrement…':mode==='edit'?'Enregistrer les modifications':mode==='product'&&form.kind==='phone'?'Enregistrer et ajouter un IMEI':'Enregistrer'}</button>
    </form>}</div></div>}
    {scanField&&<div className="scanner-on-top"><Scanner onRead={readStockImei} onClose={()=>setScanField(null)}/></div>}
  </div>
}

function ClientsPage({clients,onRefresh,onReceipt,notify,online}: {clients:Client[];onRefresh:()=>Promise<void>;onReceipt:(sale:Sale)=>void;notify:Notify;online:boolean}) {
  const [show,setShow]=useState(false)
  const [selected,setSelected]=useState<Client|null>(null)
  const [name,setName]=useState('')
  const [phone,setPhone]=useState('')
  const [busy,setBusy]=useState(false)
  const [query,setQuery]=useState('')
  async function create(e:React.FormEvent){
    e.preventDefault();setBusy(true)
    try{await api('/clients/',json({name,phone}));notify('Client ajouté.');setShow(false);setName('');setPhone('');await onRefresh()}
    catch(err){notify((err as Error).message,true)}finally{setBusy(false)}
  }
  const filtered=clients.filter(c=>(c.name+' '+c.phone).toLowerCase().includes(query.toLowerCase()))
  const totalDebt=clients.reduce((sum,c)=>sum+Number(c.debt_total),0)
  const owingClients=clients.filter(c=>Number(c.debt_total)>0).length
  if(!online)return <div className="page-section"><div className="page-head"><div><span className="eyebrow">Relation client</span><h1>Clients & reliquats</h1><p>Informations financières confirmées par le serveur.</p></div></div><div className="notice danger"><WifiOff size={18}/> Les créances et paiements nécessitent une connexion serveur pour afficher des soldes exacts. Les ventes locales restent disponibles dans la caisse.</div></div>
  return <div className="page-section">
    <div className="page-head"><div><span className="eyebrow">Relation client</span><h1>Clients & reliquats</h1>
      <p>Chaque dette et chaque versement restent rattachés à leur facture.</p></div>
      <button className="btn primary" onClick={()=>setShow(true)}><Plus size={17}/> Nouveau client</button></div>
    <div className="debt-overview">
      <div className="panel debt-stat"><span>Créances clients</span><strong>{money(totalDebt)}</strong><small>Reliquats confirmés par le serveur</small></div>
      <div className="panel debt-stat"><span>Clients débiteurs</span><strong>{owingClients}</strong><small>Avec une ou plusieurs factures impayées</small></div>
      <div className="panel debt-stat"><span>Clients enregistrés</span><strong>{clients.length}</strong><small>Fiches consultables individuellement</small></div>
    </div>
    <div className="panel table-panel">
      <div className="table-toolbar"><div className="search-inline"><Search size={18}/><input placeholder="Nom ou numéro de téléphone…" value={query} onChange={e=>setQuery(e.target.value)}/></div>
        <span className="muted small">{filtered.length} clients</span></div>
      <div className="responsive-table desktop-data-table">
        <table><thead><tr><th>Client</th><th>Téléphone</th><th>Factures impayées</th><th>Dette totale</th><th>Action</th></tr></thead><tbody>
          {filtered.map(c=><tr key={c.id}><td><strong>{c.name}</strong></td><td>{c.phone||'—'}</td>
            <td><span className={`status ${c.unpaid_invoices.length?'warn':'good'}`}>{c.unpaid_invoices.length} impayée(s)</span></td>
            <td><b>{money(c.debt_total)}</b></td>
            <td><button className="btn tiny secondary" onClick={()=>setSelected(c)}>Voir le compte <ChevronRight size={14}/></button></td></tr>)}
        </tbody></table>
      </div>
      <div className="mobile-data-cards">
        {filtered.map(c=><button key={c.id} className="mobile-data-card" onClick={()=>setSelected(c)}>
          <div className="mobile-data-card-top"><strong>{c.name}</strong><span className={`status ${Number(c.debt_total)>0?'warn':'good'}`}>{Number(c.debt_total)>0?'Impayé':'À jour'}</span></div>
          <span className="muted small">{c.phone||'Téléphone non renseigné'}</span>
          <div className="mobile-data-card-foot"><span>{c.unpaid_invoices.length} facture(s) impayée(s)</span><strong>{money(c.debt_total)}</strong></div>
        </button>)}
      </div>
      {!filtered.length&&<div className="empty-state compact">Aucun client pour cette recherche.</div>}
    </div>
    {show&&<div className="overlay" role="dialog" aria-modal="true"><div className="modal"><div className="modal-head"><h2>Nouveau client</h2>
      <button className="icon-button" onClick={()=>setShow(false)} aria-label="Fermer"><X size={20}/></button></div>
      <form className="form-stack" onSubmit={e=>void create(e)}>
        <label>Nom du client<input required value={name} onChange={e=>setName(e.target.value)} placeholder="Nom et prénom"/></label>
        <label>Téléphone<input value={phone} onChange={e=>setPhone(e.target.value)} placeholder="Numéro de téléphone"/></label>
        <button className="btn primary full" disabled={busy}>Enregistrer</button>
      </form></div></div>}
    {selected&&<ClientAccount client={selected} onClose={()=>setSelected(null)} onRefresh={onRefresh} onReceipt={onReceipt} notify={notify}/>}
  </div>
}

function SalesPage({sales,onRefresh,onReceipt,notify}: {sales:Sale[];onRefresh:()=>Promise<void>;onReceipt:(sale:Sale)=>void;notify:Notify}) {
  const [selected,setSelected]=useState<Sale|null>(null)
  const [query,setQuery]=useState('')
  const [filter,setFilter]=useState<'all'|'unpaid'>('all')
  const shown=sales.filter(s=>(filter==='all'||Number(s.balance)>0)&&
    (s.invoice_number+' '+s.client_name+' '+s.lines.map(l=>l.description).join(' ')).toLowerCase().includes(query.toLowerCase()))
  const outstanding=sales.reduce((sum,s)=>sum+Number(s.balance),0)
  return <div className="page-section">
    <div className="page-head"><div><span className="eyebrow">Historique des transactions</span><h1>Factures & ventes</h1>
      <p>Suivez les règlements et détaillez chaque transaction.</p></div></div>
    <div className="debt-overview">
      <div className="panel debt-stat"><span>Factures chargées</span><strong>{sales.length}</strong><small>Les 100 dernières ventes du serveur</small></div>
      <div className="panel debt-stat"><span>Factures impayées</span><strong>{sales.filter(s=>Number(s.balance)>0).length}</strong><small>Dans les dernières ventes chargées</small></div>
      <div className="panel debt-stat"><span>Reliquats des ventes chargées</span><strong>{money(outstanding)}</strong><small>Chaque dette reste sur sa facture</small></div>
    </div>
    <div className="panel table-panel">
      <div className="table-toolbar sales-toolbar"><div className="search-inline"><Search size={18}/><input placeholder="Facture, client ou article…" value={query} onChange={e=>setQuery(e.target.value)}/></div>
        <div className="client-filter" role="group" aria-label="Filtrer les ventes">
          <button className={filter==='all'?'active':''} onClick={()=>setFilter('all')}>Toutes</button>
          <button className={filter==='unpaid'?'active':''} onClick={()=>setFilter('unpaid')}>Impayées</button>
        </div><span className="muted small">{shown.length} factures</span></div>
      <div className="responsive-table desktop-data-table"><table><thead>
        <tr><th>Facture</th><th>Date</th><th>Client</th><th>Montant</th><th>Reliquat</th><th>Action</th></tr></thead><tbody>
        {shown.map(s=><tr key={s.id}><td><strong className="mono">{s.invoice_number}</strong></td><td>{dateTime(s.created_at)}</td><td>{s.client_name}</td>
          <td>{money(s.total)}</td><td><span className={`status ${Number(s.balance)===0?'good':'warn'}`}>{money(s.balance)}</span></td>
          <td><button className="btn tiny secondary" onClick={()=>setSelected(s)}>Détails <ChevronRight size={14}/></button></td></tr>)}
      </tbody></table></div>
      <div className="mobile-data-cards">{shown.map(s=><button className="mobile-data-card" key={s.id} onClick={()=>setSelected(s)}>
        <div className="mobile-data-card-top"><strong className="mono">{s.invoice_number}</strong><span className={`status ${Number(s.balance)===0?'good':'warn'}`}>{Number(s.balance)===0?'Soldée':'Impayée'}</span></div>
        <span className="muted small">{s.client_name} · {dateTime(s.created_at)}</span>
        <div className="mobile-data-card-foot"><strong>{money(s.total)}</strong><span>Reste : {money(s.balance)}</span></div>
      </button>)}</div>
      {!shown.length&&<div className="empty-state compact">Aucune facture trouvée.</div>}
    </div>
    {selected&&<InvoiceDetail sale={selected} onClose={()=>setSelected(null)} onReceipt={onReceipt} notify={notify}
      onUpdated={async sale=>{setSelected(sale);await onRefresh()}}/>}
  </div>
}

function SettingsPage({shop,onRefresh,notify,owner,theme,setTheme}: {shop:Shop;onRefresh:()=>Promise<void>;notify:Notify;owner:boolean;theme:string;setTheme:(t:string)=>void}) {
  const [name,setName]=useState(shop.name)
  const [phone,setPhone]=useState(shop.phone)
  const [address,setAddress]=useState(shop.address)
  const [footer,setFooter]=useState(shop.footer)
  const [logo,setLogo]=useState<File|null>(null)
  const [busy,setBusy]=useState(false)
  useEffect(()=>{setName(shop.name);setPhone(shop.phone);setAddress(shop.address);setFooter(shop.footer)},[shop])
  async function save(e:React.FormEvent){e.preventDefault();setBusy(true);try{const form=new FormData();form.append('name',name);form.append('phone',phone);form.append('address',address);form.append('footer',footer);if(logo)form.append('logo',logo);await api('/settings/',{method:'PATCH',body:form});notify('Paramètres enregistrés.');setLogo(null);await onRefresh()}catch(err){notify((err as Error).message,true)}finally{setBusy(false)}}
  return <div className="page-section"><div className="page-head"><div><span className="eyebrow">Personnalisation</span><h1>Paramètres</h1><p>Votre boutique, votre image, votre confort.</p></div></div><div className="settings-grid"><div className="panel settings-panel"><h2>Apparence</h2><p className="muted">Choisissez le thème qui vous convient.</p><div className="theme-picker"><button className={theme==='light'?'selected':''} onClick={()=>setTheme('light')}><Sun size={21}/> Clair</button><button className={theme==='dark'?'selected':''} onClick={()=>setTheme('dark')}><Moon size={21}/> Sombre</button><button className={theme==='system'?'selected':''} onClick={()=>setTheme('system')}><Activity size={21}/> Auto</button></div></div>
      <div className="panel settings-panel"><h2>Informations boutique</h2><p className="muted">Ces informations apparaissent sur vos factures.</p><form onSubmit={e=>void save(e)} className="form-stack"><label>Nom commercial<input required disabled={!owner} value={name} onChange={e=>setName(e.target.value)}/></label><label>Téléphone<input disabled={!owner} value={phone} onChange={e=>setPhone(e.target.value)}/></label><label>Adresse<input disabled={!owner} value={address} onChange={e=>setAddress(e.target.value)}/></label><label>Message en bas des factures<input disabled={!owner} value={footer} onChange={e=>setFooter(e.target.value)}/></label>{owner&&<label>Logo de la boutique <small>(PNG ou JPG)</small><input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setLogo(e.target.files?.[0]||null)}/></label>}{shop.logo&&<img src={shop.logo} className="settings-logo" alt="Logo actuel"/>}{owner&&<button className="btn primary" disabled={busy}>{busy?'Enregistrement…':'Enregistrer les modifications'}</button>}</form></div>
      <div className="panel settings-panel"><h2>Synchronisation</h2><p className="muted">Les ventes provisoires et les conflits se consultent dans « Synchronisation ». Sauvegardez régulièrement le serveur et n'effacez pas les données de ce navigateur avant validation.</p><div className="notice"><Wifi size={17}/> Hors connexion, les ventes restent provisoires. Seul le serveur confirme la facture et le stock.</div></div></div>
  </div>
}

export default function App(){
  const [user,setUser]=useState<User|null>(null)
  const [loading,setLoading]=useState(Boolean(auth.getToken()))
  const [page,setPage]=useState<Page>('pos')
  const [sidebar,setSidebar]=useState(false)
  const [collapsed,setCollapsed]=useState(false)
  const [online,setOnline]=useState(navigator.onLine)
  const [theme,setTheme]=useState(localStorage.getItem('fonisugu_theme')||'system')
  const [notice,setNotice]=useState<{message:string;danger:boolean}|null>(null)
  const [products,setProducts]=useState<Product[]>([])
  const [phones,setPhones]=useState<Phone[]>([])
  const [clients,setClients]=useState<Client[]>([])
  const [sales,setSales]=useState<Sale[]>([])
  const [dash,setDash]=useState<Dashboard|null>(null)
  const [shop,setShop]=useState<Shop>(defaultShop)
  const [receipt,setReceipt]=useState<Sale|null>(null)
  const [provisional,setProvisional]=useState<LocalOperation|null>(null)
  const [outboxCount,setOutboxCount]=useState(0)
  const owner=user?.role==='owner'
  const notify:Notify=useCallback((message,danger=false)=>setNotice({message,danger}),[])

  useEffect(()=>{const x=()=>setOnline(navigator.onLine);window.addEventListener('online',x);window.addEventListener('offline',x);return()=>{window.removeEventListener('online',x);window.removeEventListener('offline',x)}},[])
  useEffect(()=>{localStorage.setItem('fonisugu_theme',theme);const dark=theme==='dark'||(theme==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.dataset.theme=dark?'dark':'light';const mq=window.matchMedia('(prefers-color-scheme: dark)');const fn=()=>{if(theme==='system')document.documentElement.dataset.theme=mq.matches?'dark':'light'};mq.addEventListener('change',fn);return()=>mq.removeEventListener('change',fn)},[theme])
  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(null),4200);return()=>clearTimeout(t)},[notice])
  useEffect(()=>{const expired=()=>{sessionStorage.removeItem('fonisugu_session_user');setUser(null);notify('Session expirée. Reconnectez-vous.',true)};window.addEventListener('fonisugu:expired',expired);return()=>window.removeEventListener('fonisugu:expired',expired)},[notify])
  useEffect(()=>{
    if(!auth.getToken()){setLoading(false);return}
    api<User>('/auth/me/').then(u=>{
      sessionStorage.setItem('fonisugu_session_user',JSON.stringify(u))
      setUser(u);setPage(u.role==='owner'?'dashboard':'pos')
    }).catch(error=>{
      if(error instanceof TypeError){
        const cached=sessionStorage.getItem('fonisugu_session_user')
        if(cached){try{const u=JSON.parse(cached) as User;setUser(u);setPage('pos')}catch{auth.clear()}}
        else auth.clear()
      }else{auth.clear();sessionStorage.removeItem('fonisugu_session_user')}
    }).finally(()=>setLoading(false))
  },[])

  const refresh=useCallback(async()=>{
    if(!user)return
    try{
      const [p,u,c,s,b,h]=await Promise.all([
        api<Product[]|{results:Product[]}>('/products/'),
        api<Phone[]|{results:Phone[]}>('/phones/'),
        api<Client[]|{results:Client[]}>('/clients/'),
        api<Sale[]>('/sales/'),
        user.role==='owner'?api<Dashboard>('/dashboard/'):Promise.resolve(null),
        api<Shop>('/settings/'),
      ])
      const people=unwrap(c)
      setProducts(unwrap(p));setPhones(unwrap(u));setClients(people);setSales(s);setDash(b);setShop(h)
      await cacheClients(user.id,people.map(x=>({id:x.id,name:x.name})))
    }catch(e){
      if(e instanceof TypeError || !navigator.onLine){
        try{
          const people=await cachedClients(user.id)
          setClients(people.map(x=>({id:x.id,name:x.name,phone:'',address:'',debt_total:0,unpaid_invoices:[]})))
        }catch(error){notify((error as Error).message,true)}
      }else notify((e as Error).message,true)
    }
  },[user,notify])
  useEffect(()=>{void refresh()},[refresh])

  useEffect(()=>{
    if(!user)return
    let active=true
    const update=()=>{void listOperations(user.id).then(ops=>{if(active)setOutboxCount(ops.filter(x=>x.status!=='resolved').length)}).catch(()=>{})}
    update()
    window.addEventListener('fonisugu:outbox',update)
    return()=>{active=false;window.removeEventListener('fonisugu:outbox',update)}
  },[user])

  const runSync=useCallback(async():Promise<SyncOutcome>=>{
    if(!user)throw new Error('Session nécessaire.')
    const results=await syncLocalSales(user.id)
    window.dispatchEvent(new Event('fonisugu:outbox'))
    if(results.accepted.length)await refresh()
    return results
  },[user,refresh])

  useEffect(()=>{
    if(!user)return
    const attempt=()=>{
      if(!navigator.onLine)return
      void runSync().then(result=>{
        if(result.accepted.length)notify(result.accepted.length+' vente(s) locale(s) validée(s) par le serveur.')
        if(result.conflicts)notify(result.conflicts+' vente(s) locale(s) nécessitent une correction.',true)
      }).catch(()=>{/* conserve la file, réessaie au prochain retour réseau */})
    }
    const init=setTimeout(attempt,1200)
    const tick=setInterval(attempt,30000)
    window.addEventListener('online',attempt)
    return()=>{clearTimeout(init);clearInterval(tick);window.removeEventListener('online',attempt)}
  },[user,runSync,notify])

  function login(u:User){sessionStorage.setItem('fonisugu_session_user',JSON.stringify(u));setUser(u);setPage(u.role==='owner'?'dashboard':'pos')}
  function logout(){
    auth.clear();sessionStorage.removeItem('fonisugu_session_user')
    setUser(null);setReceipt(null);setProvisional(null)
  }
  function go(p:Page){setPage(p);setSidebar(false)}
  function sold(s:Sale){setReceipt(s);void refresh()}

  if(loading)return <div className="loading-screen"><Logo/><RefreshCw className="spinner"/></div>
  if(!user)return <Login onSuccess={login}/>
  const title=pages.find(x=>x.id===page)?.name||'FoniSugu'
  const visiblePages=pages.filter(p=>owner||p.id!=='dashboard')

  return <div className={`app-shell ${collapsed?'nav-collapsed':''}`}>
    {sidebar&&<button className="sidebar-scrim" onClick={()=>setSidebar(false)} aria-label="Fermer le menu"/>}
    <aside className={`sidebar ${sidebar?'open':''}`}><div className="sidebar-top"><Logo compact={collapsed}/><button className="collapse-trigger" onClick={()=>setCollapsed(!collapsed)} aria-label="Réduire le menu"><Menu size={19}/></button></div><div className="sidebar-group"><span className="nav-label">ESPACE BOUTIQUE</span><nav>{visiblePages.map(p=><button title={p.name} key={p.id} onClick={()=>go(p.id)} className={`nav-item ${page===p.id?'active':''}`}><p.icon size={20}/><span>{p.name}</span>{page===p.id&&<span className="nav-dot"/>}</button>)}</nav></div>
      <div className="sidebar-bottom"><div className="side-help"><div className="side-help-icon"><ShieldCheck size={21}/></div><strong>FoniSugu POS</strong><p>Chaque IMEI et chaque facture sont tracés.</p></div><button className="nav-item logout" onClick={logout}><LogOut size={19}/><span>Déconnexion</span></button></div></aside>
    <div className="main-area"><header className="topbar"><div className="top-left"><button className="icon-button menu-mobile" onClick={()=>setSidebar(true)} aria-label="Ouvrir le menu"><Menu size={22}/></button><div className="breadcrumbs">Boutique <ChevronRight size={15}/> <b>{title}</b></div></div><div className="top-actions"><div className={`connection ${online?'connected':'disconnected'}`}>{online?<Wifi size={16}/>:<WifiOff size={16}/>}<span>{online?'Connecté':'Hors ligne'}{outboxCount>0?' · '+outboxCount+' local':''}</span></div><button className="theme-toggle" title="Changer le thème" onClick={()=>setTheme(theme==='light'?'dark':theme==='dark'?'system':'light')}>{theme==='dark'?<Moon size={18}/>:theme==='light'?<Sun size={18}/>:<Activity size={18}/>}</button><button className="user-profile-trigger" type="button" onClick={()=>go('profile')} aria-label="Ouvrir mon profil" title="Mon profil">
  <div className="user-avatar">{user.photo?<img src={user.photo} alt="" />:user.username.slice(0,2).toUpperCase()}</div>
  <div className="user-top"><strong>{[user.first_name,user.last_name].filter(Boolean).join(' ')||user.username}</strong><span>{owner?'Propriétaire':user.role==='seller'?'Vendeur':user.role}</span></div>
  <ChevronDown size={15} className="muted user-chevron"/>
</button></div></header>
      <div className="page-wrapper">{page==='dashboard'&&(owner?<DashboardPage data={dash} onGo={go}/>:<div className="notice danger">Accès réservé au propriétaire.</div>)}
        {page==='pos'&&<POSPage clients={clients} onSold={sold} onLocalSale={setProvisional} notify={notify} userId={user.id}/>}
        {page==='stock'&&<StockPage products={products} phones={phones} onRefresh={refresh} notify={notify} owner={owner}/>}
        {page==='clients'&&<ClientsPage clients={clients} onRefresh={refresh} onReceipt={setReceipt} notify={notify} online={online}/>}
        {page==='sales'&&<SalesPage sales={sales} onRefresh={refresh} onReceipt={setReceipt} notify={notify}/>}
        {page==='settings'&&<SettingsPage shop={shop} onRefresh={refresh} notify={notify} owner={owner} theme={theme} setTheme={setTheme}/>}
        {page==='sync'&&<SyncCenter userId={user.id} shop={shop} online={online} notify={notify} onSync={runSync}/>}
        {page==='profile'&&<ProfilePage user={user} online={online} notify={notify}
          onUpdate={updated=>{setUser(updated);sessionStorage.setItem('fonisugu_session_user',JSON.stringify(updated))}}
          onPasswordChanged={logout}/>} 
      </div></div>
    {receipt&&<Receipt sale={receipt} shop={shop} onClose={()=>setReceipt(null)}/>}
    {provisional&&<ProvisionalReceipt op={provisional} shop={shop} onClose={()=>setProvisional(null)}/>}
    {notice&&<div role="status" className={`toast ${notice.danger?'toast-danger':''}`}><span>{notice.danger?<CircleAlert size={20}/>:<Check size={20}/>}</span>{notice.message}<button className="icon-button" onClick={()=>setNotice(null)} aria-label="Fermer"><X size={16}/></button></div>}
  </div>
}
