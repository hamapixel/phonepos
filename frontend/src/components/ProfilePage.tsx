import { useEffect, useState } from 'react'
import { Camera, CheckCircle2, Eye, EyeOff, KeyRound, LockKeyhole, Mail, Phone, Save, ShieldCheck, UserRound, UserRoundCheck } from 'lucide-react'
import { api, json } from '../api'
import type { User } from '../types'

type Props = {
  user: User
  online: boolean
  onUpdate: (user: User) => void
  onPasswordChanged: () => void
  notify: (message: string, danger?: boolean) => void
}

const roleLabel: Record<string, string> = {
  owner: 'Propriétaire',
  seller: 'Vendeur',
  technician: 'Technicien',
  unassigned: 'Collaborateur',
}

export default function ProfilePage({ user, online, onUpdate, onPasswordChanged, notify }: Props) {
  const [firstName, setFirstName] = useState(user.first_name || '')
  const [lastName, setLastName] = useState(user.last_name || '')
  const [email, setEmail] = useState(user.email || '')
  const [phone, setPhone] = useState(user.phone || '')
  const [photo, setPhoto] = useState<File | null>(null)
  const [preview, setPreview] = useState('')
  const [saving, setSaving] = useState(false)
  const [changing, setChanging] = useState(false)
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [visible, setVisible] = useState<Record<string, boolean>>({})
  const initials = [user.first_name?.[0], user.last_name?.[0]].filter(Boolean).join('').toUpperCase()
    || user.username.slice(0,2).toUpperCase()
  const displayName = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username

  useEffect(() => {
    setFirstName(user.first_name || '')
    setLastName(user.last_name || '')
    setEmail(user.email || '')
    setPhone(user.phone || '')
  }, [user])

  useEffect(() => {
    if (!photo) { setPreview(''); return }
    const url = URL.createObjectURL(photo)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault()
    if (!online) { notify('Connectez-vous au serveur pour modifier le profil.', true); return }
    setSaving(true)
    try {
      const data = new FormData()
      data.append('first_name',firstName.trim())
      data.append('last_name',lastName.trim())
      data.append('email',email.trim())
      data.append('phone',phone.trim())
      if (photo) data.append('photo',photo)
      const updated = await api<User>('/auth/me/',{method:'PATCH', body:data})
      onUpdate(updated)
      setPhoto(null)
      notify('Profil mis à jour avec succès.')
    } catch(err) { notify((err as Error).message,true) }
    finally { setSaving(false) }
  }

  async function changePassword(e: React.FormEvent) {
    e.preventDefault()
    if (!online) { notify('Connectez-vous au serveur pour changer le mot de passe.',true);return }
    if (newPassword !== confirmPassword) { notify('Les nouveaux mots de passe ne correspondent pas.',true);return }
    setChanging(true)
    try {
      await api('/auth/change-password/',json({
        current_password:currentPassword,
        new_password:newPassword,
        confirm_password:confirmPassword,
      }))
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword('')
      notify('Mot de passe changé. Reconnectez-vous.')
      onPasswordChanged()
    } catch(err) { notify((err as Error).message,true) }
    finally { setChanging(false) }
  }

  function passwordInput(id:string,label:string,value:string,setValue:(next:string)=>void,autocomplete:string) {
    return <label htmlFor={id} className="profile-field">
      <span>{label}</span>
      <div className="password-control">
        <LockKeyhole size={17} className="profile-field-icon"/>
        <input id={id} required minLength={id==='profile-current'?1:8} type={visible[id]?'text':'password'}
          value={value} autoComplete={autocomplete} onChange={e=>setValue(e.target.value)}
          placeholder={id==='profile-current'?'Votre mot de passe actuel':'••••••••••'} />
        <button type="button" className="password-eye" aria-label={visible[id]?'Masquer le mot de passe':'Afficher le mot de passe'}
          aria-pressed={Boolean(visible[id])} onClick={()=>setVisible(v=>({...v,[id]:!v[id]}))}>
          {visible[id]?<EyeOff size={18}/>:<Eye size={18}/>}
        </button>
      </div>
    </label>
  }

  return <div className="page-section profile-page">
    <div className="page-head"><div><span className="eyebrow">Espace personnel</span>
      <h1>Mon profil</h1><p>Votre identité, votre sécurité et vos informations au même endroit.</p></div>
      <span className="profile-security"><ShieldCheck size={16}/> Compte personnel</span></div>

    <section className="panel profile-banner">
      <div className="profile-banner-gradient"/>
      <div className="profile-banner-body">
        <div className="profile-photo">
          {preview||user.photo?<img src={preview||user.photo||''} alt="Photo de profil" />:<span>{initials}</span>}
        </div>
        <div className="profile-banner-title">
          <span>Mon compte FoniSugu</span><h2>{displayName}</h2>
          <p><UserRoundCheck size={15}/> {roleLabel[user.role]||user.role} · @{user.username}</p>
        </div>
      </div>
    </section>

    <div className="profile-columns">
      <section className="panel profile-card">
        <header className="profile-card-head"><div className="profile-card-icon"><UserRound size={21}/></div>
          <div><h2>Informations personnelles</h2><p>Modifiez votre identité et vos coordonnées.</p></div></header>
        <form className="form-stack" onSubmit={e=>void saveProfile(e)}>
          <div className="form-grid">
            <label>Prénom<input value={firstName} onChange={e=>setFirstName(e.target.value)} maxLength={150} placeholder="Votre prénom" autoComplete="given-name"/></label>
            <label>Nom<input value={lastName} onChange={e=>setLastName(e.target.value)} maxLength={150} placeholder="Votre nom" autoComplete="family-name"/></label>
          </div>
          <div className="profile-input-grid">
            <label><span><Mail size={15}/> Adresse e-mail</span><input value={email} onChange={e=>setEmail(e.target.value)} type="email" placeholder="exemple@email.com" autoComplete="email"/></label>
            <label><span><Phone size={15}/> Téléphone</span><input value={phone} onChange={e=>setPhone(e.target.value)} maxLength={30} placeholder="+223 00 00 00 00" autoComplete="tel"/></label>
          </div>
          <label className="profile-photo-input"><span><Camera size={16}/> Photo de profil</span>
            <span className="profile-file-trigger"><Camera size={17}/> Choisir une photo</span>
            <input className="profile-file-input" type="file" accept="image/png,image/jpeg,image/webp"
              onChange={e=>setPhoto(e.target.files?.[0]||null)}/>
            <small>{photo?.name||'Aucun fichier choisi'} · JPG, PNG ou WebP (2 Mo maximum)</small></label>
          <div className="profile-readonly"><UserRound size={16}/><span>Identifiant</span><strong>@{user.username}</strong><small>Non modifiable</small></div>
          <button className="btn primary profile-save" type="submit" disabled={saving||!online}>
            <Save size={17}/>{saving?'Enregistrement…':'Enregistrer le profil'}
          </button>
        </form>
      </section>

      <section className="panel profile-card">
        <header className="profile-card-head"><div className="profile-card-icon"><KeyRound size={21}/></div>
          <div><h2>Sécurité du compte</h2><p>Changez votre mot de passe en toute sécurité.</p></div></header>
        <div className="profile-security-notice"><CheckCircle2 size={18}/>
          Le nouveau mot de passe déconnectera les anciennes sessions.</div>
        <form className="form-stack profile-password-form" onSubmit={e=>void changePassword(e)}>
          {passwordInput('profile-current','Mot de passe actuel',currentPassword,setCurrentPassword,'current-password')}
          {passwordInput('profile-new','Nouveau mot de passe',newPassword,setNewPassword,'new-password')}
          {passwordInput('profile-confirm','Confirmer le nouveau mot de passe',confirmPassword,setConfirmPassword,'new-password')}
          <p className="muted small">Utilisez un mot de passe unique, long et difficile à deviner.</p>
          <button className="btn secondary profile-save" type="submit" disabled={changing||!online}>
            <KeyRound size={17}/>{changing?'Modification…':'Modifier le mot de passe'}
          </button>
        </form>
      </section>
    </div>
  </div>
}
