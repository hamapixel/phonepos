import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Clock3, Printer, RefreshCw, ShieldAlert, WifiOff, X } from 'lucide-react'
import { listOperations, resolveConflict } from '../offline'
import type { LocalOperation, SyncOutcome } from '../offline'
import type { Shop } from '../types'
import { dateTime, money } from '../api'

type Props = {
  userId:number
  online:boolean
  shop:Shop
  notify:(message:string,danger?:boolean)=>void
  onSync:()=>Promise<SyncOutcome>
}

export function ProvisionalReceipt({op,shop,onClose}: {op:LocalOperation;shop:Shop;onClose:()=>void}) {
  const due=op.total-op.payload.amount_paid
  return <div className="overlay receipt-overlay" role="dialog" aria-modal="true" aria-label="Justificatif provisoire">
    <div className="receipt-dialog">
      <div className="receipt-controls hstack"><h2>Justificatif local</h2>
        <button className="btn primary" onClick={()=>window.print()}><Printer size={17}/> Imprimer</button>
        <button className="icon-button" aria-label="Fermer" onClick={onClose}><X size={20}/></button>
      </div>
      <article className="receipt-paper provisional-paper">
        <div className="receipt-header"><h2>{shop.name || 'FoniSugu'}</h2><p>{shop.phone} {shop.address}</p></div>
        <div className="provisional-banner">
          <strong>JUSTIFICATIF PROVISOIRE</strong>
          <span>NON SYNCHRONISÉ — CE DOCUMENT N'EST PAS UNE FACTURE DÉFINITIVE</span>
        </div>
        <div className="receipt-title"><strong>Référence locale</strong><span>{op.id}</span></div>
        <div className="receipt-info"><div><small>Client</small><b>{op.clientName || 'Client comptoir'}</b></div>
          <div><small>Date locale</small><b>{dateTime(op.createdAt)}</b></div></div>
        <table className="receipt-table"><thead><tr><th>Article</th><th>Qté</th><th>Montant</th></tr></thead>
          <tbody>{op.lines.map(line=><tr key={line.key}><td><strong>{line.name}</strong>
            {line.imei&&<small>IMEI : {line.imei}</small>}</td><td>{line.quantity}</td><td>{money(line.unitPrice*line.quantity)}</td></tr>)}</tbody></table>
        <div className="receipt-totals"><div><span>Remise</span><strong>{money(op.payload.discount)}</strong></div>
          <div className="receipt-grand"><span>TOTAL PROVISOIRE</span><strong>{money(op.total)}</strong></div>
          <div><span>Somme déclarée reçue (espèces)</span><strong>{money(op.payload.amount_paid)}</strong></div>
          <div><span>Reste estimé</span><strong>{money(due)}</strong></div></div>
        <div className="receipt-footer">À vérifier lors du retour de connexion. La vente peut être refusée en cas de conflit de stock.</div>
      </article>
    </div>
  </div>
}

export default function SyncCenter({userId,online,shop,notify,onSync}:Props) {
  const [operations,setOperations]=useState<LocalOperation[]>([])
  const [busy,setBusy]=useState(false)
  const [receipt,setReceipt]=useState<LocalOperation|null>(null)
  const refresh=useCallback(async()=>{try{setOperations(await listOperations(userId))}catch(e){notify((e as Error).message,true)}},[userId,notify])

  useEffect(()=>{
    void refresh()
    const handler=()=>{void refresh()}
    window.addEventListener('fonisugu:outbox',handler)
    window.addEventListener('online',handler)
    return()=>{window.removeEventListener('fonisugu:outbox',handler);window.removeEventListener('online',handler)}
  },[refresh])

  async function synchronize(){
    setBusy(true)
    try {
      const result=await onSync()
      notify(result.conflicts?result.conflicts+' vente(s) en conflit. Vérifiez les lignes.':'Synchronisation terminée.',result.conflicts>0)
    }catch(e){notify((e as Error).message,true)}
    finally{await refresh();setBusy(false)}
  }

  async function archive(op:LocalOperation){
    if(!window.confirm('Avez-vous traité ce conflit (correction ou remboursement du client) ? La trace locale sera conservée.')) return
    try{await resolveConflict(userId,op.id);await refresh();window.dispatchEvent(new Event('fonisugu:outbox'));notify('Conflit marqué comme traité.')}
    catch(e){notify((e as Error).message,true)}
  }

  const pending=operations.filter(x=>x.status==='pending').length
  const conflicts=operations.filter(x=>x.status==='conflict').length
  return <div className="page-section">
    <div className="page-head"><div><span className="eyebrow">P04 · Mode hors connexion</span><h1>Synchronisation</h1>
      <p>Chaque opération reste provisoire jusqu’à son acceptation par le serveur.</p></div>
      <button className="btn primary" disabled={!online||busy||!pending} onClick={()=>void synchronize()}>
        <RefreshCw size={17} className={busy?'spinner':''}/> {busy?'Synchronisation…':'Synchroniser maintenant'}
      </button></div>
    <div className="sync-summary">
      <div className="panel sync-summary-card"><Clock3 size={22}/><div><strong>{pending}</strong><span>En attente</span></div></div>
      <div className="panel sync-summary-card"><ShieldAlert size={22}/><div><strong>{conflicts}</strong><span>Conflits à résoudre</span></div></div>
      <div className="panel sync-summary-card"><CheckCircle2 size={22}/><div><strong>{operations.filter(x=>x.status==='resolved').length}</strong><span>Traités localement</span></div></div>
    </div>
    {!online&&<p className="notice"><WifiOff size={18}/> Connexion absente. Les justificatifs locaux sont conservés sur cet appareil.</p>}
    <div className="panel table-panel">
      <div className="table-title"><h2>Journal des opérations locales</h2><span className="muted">Ne videz pas les données du navigateur avant synchronisation.</span></div>
      {!operations.length?<div className="empty-state compact">Aucune opération locale non synchronisée.</div>:
        <div className="sync-list">{operations.map(op=><div className="sync-entry" key={op.id}>
          <div className="sync-entry-main"><strong>{op.clientName||'Client comptoir'} · {money(op.total)}</strong>
            <small>{dateTime(op.createdAt)} · {op.lines.map(x=>x.name).join(', ')}</small>
            <small className="mono">LOCAL-{op.id.slice(0,8)}</small>
            {op.reason&&<span className="sync-error"><AlertTriangle size={15}/>{op.reason}</span>}</div>
          <div className="sync-actions"><span className={'status '+(op.status==='conflict'?'warn':op.status==='resolved'?'neutral':'good')}>{op.status==='pending'?'En attente':op.status==='conflict'?'Conflit':'Traité'}</span>
            <button className="btn tiny secondary" onClick={()=>setReceipt(op)}><Printer size={15}/> Justificatif</button>
            {op.status==='conflict'&&<button className="btn tiny secondary" onClick={()=>void archive(op)}>Marquer traité</button>}
          </div></div>)}</div>}
    </div>
    <p className="muted small">Les opérations acceptées disparaissent de cette liste et reçoivent leur facture définitive dans « Factures & ventes ». En cas de conflit, remboursez ou corrigez l’opération avant de la marquer traitée. Les paiements Mobile Money nécessitent le réseau.</p>
    {receipt&&<ProvisionalReceipt op={receipt} shop={shop} onClose={()=>setReceipt(null)}/>}
  </div>
}
