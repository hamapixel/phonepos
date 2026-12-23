import { useEffect, useState } from 'react'
import { Banknote, CalendarDays, Check, Clock3, CreditCard, Printer, ReceiptText, ShieldCheck, Smartphone, X } from 'lucide-react'
import { api, dateTime, json, money } from '../api'
import type { Sale } from '../types'

type Props = {
  sale: Sale
  onClose: () => void
  onReceipt: (sale: Sale) => void
  onUpdated: (sale: Sale) => Promise<void>
  notify: (message: string, danger?: boolean) => void
}
const methodLabel:Record<string,string> = {cash:'Espèces', mobile:'Mobile Money', other:'Autre'}

export default function InvoiceDetail({sale,onClose,onReceipt,onUpdated,notify}:Props) {
  const [current,setCurrent] = useState(sale)
  const [amount,setAmount] = useState('')
  const [method,setMethod] = useState('cash')
  const [busy,setBusy] = useState(false)
  const [loading,setLoading] = useState(false)
  const remaining=Number(current.balance)

  useEffect(()=>{
    let keep=true
    setCurrent(sale)
    setLoading(true)
    api<Sale>(`/sales/${sale.id}/`).then(fresh=>{if(keep)setCurrent(fresh)})
      .catch(()=>{/* preserve last loaded detail if connectivity was lost */})
      .finally(()=>{if(keep)setLoading(false)})
    return()=>{keep=false}
  },[sale.id])

  async function pay(e:React.FormEvent){
    e.preventDefault()
    const value=Number(amount)
    if(!Number.isInteger(value)||value<=0||value>remaining){
      notify('Le versement doit être positif et ne pas dépasser le reliquat de cette facture.',true)
      return
    }
    setBusy(true)
    try{
      const updated=await api<Sale>(`/sales/${current.id}/payments/`,json({amount:value,method}))
      setCurrent(updated);setAmount('')
      await onUpdated(updated)
      notify('Paiement enregistré sur la facture '+updated.invoice_number+'.')
    }catch(err){notify((err as Error).message,true)}
    finally{setBusy(false)}
  }

  return <div className="overlay" role="dialog" aria-modal="true" aria-label={'Détail de facture '+current.invoice_number}>
    <div className="modal invoice-modal">
      <header className="modal-head invoice-modal-head">
        <div><span className="eyebrow">Détail de vente</span><h2>{current.invoice_number}</h2>
          <p className="muted small">Chaque versement est rattaché uniquement à cette facture.</p></div>
        <button className="icon-button" type="button" onClick={onClose} aria-label="Fermer"><X size={20}/></button>
      </header>
      <div className="invoice-hero">
        <div><span className="invoice-overline">Montant de la vente</span><strong>{money(current.total)}</strong></div>
        <span className={`status ${remaining===0?'good':'warn'}`}>{remaining===0?'Soldée':'Reste '+money(remaining)}</span>
      </div>
      <div className="invoice-meta">
        <div><span><ReceiptText size={15}/> Client</span><strong>{current.client_name || 'Client comptoir'}</strong></div>
        <div><span><CalendarDays size={15}/> Date</span><strong>{dateTime(current.created_at)}</strong></div>
        <div><span><ShieldCheck size={15}/> Vendeur</span><strong>{current.cashier_name}</strong></div>
      </div>
      <section className="invoice-section">
        <h3><Smartphone size={17}/> Articles vendus</h3>
        <div className="invoice-lines">{current.lines.map((line,i)=><div className="invoice-line" key={i}>
          <div><strong>{line.description}</strong><span>{line.quantity} × {money(line.unit_price)}</span>
            {line.imei&&<small className="mono">IMEI : {line.imei} · {line.condition}</small>}</div>
          <b>{money(line.line_total)}</b>
        </div>)}</div>
      </section>
      <div className="invoice-totals">
        <div><span>Sous-total</span><strong>{money(current.subtotal)}</strong></div>
        <div><span>Remise</span><strong>{money(current.discount)}</strong></div>
        <div className="invoice-total-line"><span>Total</span><strong>{money(current.total)}</strong></div>
        <div><span>Montant encaissé</span><strong>{money(current.amount_paid)}</strong></div>
        <div className="invoice-balance"><span>Reliquat de cette facture</span><strong>{money(current.balance)}</strong></div>
      </div>
      <section className="invoice-section">
        <h3><Clock3 size={17}/> Historique des paiements <small>({current.payments.length})</small></h3>
        {current.payments.length?<div className="invoice-payments">
          {current.payments.map(payment=><div className="invoice-payment" key={payment.id}>
            <span className="invoice-payment-icon"><Banknote size={16}/></span>
            <div><strong>{methodLabel[payment.method]||payment.method}</strong>
              <small>{dateTime(payment.received_at)}{payment.received_by_name?' · '+payment.received_by_name:''}</small></div>
            <b>+ {money(payment.amount)}</b>
          </div>)}
        </div>:<p className="muted small">Aucun paiement sur cette facture.</p>}
      </section>
      {remaining>0&&<section className="invoice-section invoice-payment-box">
        <h3><CreditCard size={17}/> Encaisser un reliquat</h3>
        <form className="invoice-payment-form" onSubmit={e=>void pay(e)}>
          <label>Montant à encaisser (FCFA)<input required inputMode="numeric" type="number" step="1"
            min="1" max={remaining} value={amount} onChange={e=>setAmount(e.target.value)}
            placeholder="Montant du versement"/></label>
          <label>Mode de règlement<select value={method} onChange={e=>setMethod(e.target.value)}>
            <option value="cash">Espèces</option><option value="mobile">Mobile Money</option><option value="other">Autre</option>
          </select></label>
          <button type="submit" disabled={busy} className="btn primary">
            <Check size={16}/>{busy?'Enregistrement…':'Enregistrer le versement'}</button>
        </form>
        <p className="muted small">Un paiement ne peut pas dépasser {money(remaining)} et ne modifiera aucune autre facture.</p>
      </section>}
      <button className="btn secondary full invoice-print" onClick={()=>onReceipt(current)}>
        <Printer size={17}/> Imprimer la facture
      </button>
      {loading&&<span className="muted small invoice-loading">Actualisation du détail…</span>}
    </div>
  </div>
}
