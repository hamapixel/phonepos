import { useEffect, useRef, useState } from 'react'
import { Camera, Keyboard, X } from 'lucide-react'

type Props = { onRead: (code: string) => void; onClose: () => void }

export default function Scanner({ onRead, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState('')
  const [manual, setManual] = useState('')
  const callback = useRef(onRead)
  callback.current = onRead

  useEffect(() => {
    let active = true
    let stop = () => {}
    async function init() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Caméra non disponible. Utilisez HTTPS ou localhost.')
        const { BrowserMultiFormatReader } = await import('@zxing/browser')
        if (!active || !video.current) return
        const reader = new BrowserMultiFormatReader()
        const controls = await reader.decodeFromConstraints({ video: { facingMode: 'environment' }, audio: false }, video.current, (result) => {
          if (result && active) {
            active = false
            callback.current(result.getText().trim())
          }
        })
        stop = () => controls.stop()
        if (!active) stop()
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Impossible d’ouvrir la caméra.')
      }
    }
    void init()
    return () => { active = false; stop() }
  }, [])

  return <div className="overlay" role="dialog" aria-modal="true" aria-label="Scanner un code">
    <div className="modal scanner-modal">
      <div className="modal-head"><div><span className="eyebrow">Scanner</span><h2>Lire un IMEI ou code-barres</h2></div><button className="icon-button" onClick={onClose} aria-label="Fermer"><X size={19}/></button></div>
      <div className="camera-box"><video ref={video} autoPlay muted playsInline/><div className="camera-target"/><Camera className="camera-icon" size={25}/></div>
      <p className="muted small">Placez l’IMEI ou le code-barres dans le cadre. La caméra fonctionne sur HTTPS ou localhost.</p>
      {error && <p className="notice danger">{error}</p>}
      <form className="hstack" onSubmit={e => {e.preventDefault(); if(manual.trim()) callback.current(manual.trim())}}>
        <Keyboard size={18}/><input value={manual} onChange={e=>setManual(e.target.value)} placeholder="Ou saisir / scanner avec douchette" aria-label="Code manuel" autoFocus/>
        <button className="btn primary" type="submit">Valider</button>
      </form>
    </div>
  </div>
}
