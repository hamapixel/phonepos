import { useCallback, useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, CircleAlert, CreditCard, FileText, History, Phone, Search, UserRound, Wallet, X } from 'lucide-react'
import { api, dateTime, money } from '../api'
import type { Client, ClientAccount as Account, Sale } from '../types'
import InvoiceDetail from './InvoiceDetail'

type Props = {
  client: Client
  onClose:()=>void
  onRefresh:()=>Promise<void>
  onReceipt:(sale:Sale)=>void
  notify:(message:string,danger?:boolean)=>void
}

export default function ClientAccount({client,onClose,onRefresh,onReceipt,notify}:Props){
  const [account,setAccount]=useState<Account|null>(null)
  const [page,setPage]=useState(1)
  const [query,setQuery]=useState('')
  const [status,setStatus]=useState<'all'|'unpaid'>('unpaid')
  const [selected,setSelected]=useState<Sale|null>(null)
  const [busy,setBusy]=useState(false)
  const load=useCallback(async()=>{
    setBusy(true)
    try{
      const result=await api<Account>(`/clients/${client.id}/account/?page=${page}&status=${status}&q=${encodeURIComponent(query)}`)
      setAccount(result)
    }catch(err){notify((err as Error).message,true)}
    finally{setBusy(false)}
  },[client.id,page,status,query,notify])
  useEffect(()=>{void load()},[load])
  async function paymentUpdated(_sale:Sale){await onRefresh();await load()}
  return <>
    <div className="overlay" role="dialog" aria-modal="true" aria-label={'Compte client '+client.name}>
      <div className="modal client-account-modal">
        <header className="modal-head">
          <div><span className="eyebrow">Compte client · suivi des créances</span><h2>{client.name}</h2>
            <p className="muted small"><Phone size={14}/> {client.phone||'Téléphone non renseigné'}</p></div>
          <button className="icon-button" onClick={onClose} aria-label="Fermer le compte client"><X size={20}/></button>
        </header>
        <div className="client-account-banner">
          <div><span><Wallet size={16}/> Dette totale</span><strong>{money(account?.debt_total??client.debt_total)}</strong></div>
          <div><span><CreditCard size={16}/> Factures impayées</span><strong>{account?.unpaid_count??client.unpaid_invoices.length}</strong></div>
          <div><span><History size={16}/> Ventes</span><strong>{account?.invoice_count??'—'}</strong></div>
        </div>
        <div className="client-account-toolbar">
          <div className="search-inline"><Search size={17}/><input value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}} placeholder="N° facture ou article…" /></div>
          <div className="client-filter" role="group" aria-label="Filtrer les factures">
            <button type="button" className={status==='unpaid'?'active':''} onClick={()=>{setStatus('unpaid');setPage(1)}}>Impayées</button>
            <button type="button" className={status==='all'?'active':''} onClick={()=>{setStatus('all');setPage(1)}}>Toutes</button>
          </div>
        </div>
        <p className="muted small client-account-count">{busy?'Actualisation…':`${account?.count??0} facture(s) trouvée(s)`}</p>
        <div className="client-invoice-list">
          {account?.results.map(sale=><button className="client-invoice-card" key={sale.id} onClick={()=>setSelected(sale)}>
            <div className="client-invoice-main"><span className="mono">{sale.invoice_number}</span>
              <small>{dateTime(sale.created_at)}</small>
              <span className="client-invoice-meta">{sale.lines.map(l=>l.description).join(' · ')}</span></div>
            <div className="client-invoice-amount">
              <strong>{money(sale.total)}</strong>
              <small>Payé : {money(sale.amount_paid)}</small>
              <span className={`status ${Number(sale.balance)===0?'good':'warn'}`}>Reste {money(sale.balance)}</span>
            </div><ChevronRight size={17} className="muted"/>
          </button>)}
          {!busy&&account?.results.length===0&&<div className="empty-state compact">
            <FileText size={25}/><strong>Aucune facture pour ce filtre.</strong>
          </div>}
          {!account&&!busy&&<div className="notice danger"><CircleAlert size={17}/> Impossible de charger le compte client.</div>}
        </div>
        {(account?.pages??0)>1&&<div className="client-pagination">
          <button className="btn secondary tiny" disabled={page===1||busy} onClick={()=>setPage(p=>p-1)}><ChevronLeft size={15}/> Précédent</button>
          <span>Page {page} / {account?.pages}</span>
          <button className="btn secondary tiny" disabled={page>=(account?.pages??1)||busy} onClick={()=>setPage(p=>p+1)}>Suivant <ChevronRight size={15}/></button>
        </div>}
        <p className="notice client-account-tip"><UserRound size={17}/> Chaque versement est enregistré dans la facture choisie, sans mélanger les dettes.</p>
      </div>
    </div>
    {selected&&<InvoiceDetail sale={selected} onClose={()=>setSelected(null)}
      notify={notify} onReceipt={onReceipt}
      onUpdated={async sale=>{setSelected(sale);await paymentUpdated(sale)}}/>}
  </>
}
