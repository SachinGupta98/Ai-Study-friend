import {useState} from 'react';
import {supabase} from '../lib/supabase';

export default function ResetPassword({ready}:{ready:boolean}) {
  const [message,setMessage] = useState('');
  const [busy,setBusy] = useState(false);
  return <main className="max-w-md mx-auto mt-20 p-8 rounded-2xl border bg-[var(--color-surface-primary)] text-[var(--color-text-primary)]">
    <h1 className="text-xl font-bold">Set a new password</h1>
    {!ready ? <p className="my-4">Open the latest recovery link from your email. If it has expired, request another link.</p> :
    <form className="grid gap-4 my-5" onSubmit={async e=>{
      e.preventDefault();
      const fields=new FormData(e.currentTarget);
      const password=String(fields.get('password'));
      if(password!==fields.get('confirm')) return setMessage('The passwords do not match.');
      setBusy(true);
      try {
        const {error}=await supabase.auth.updateUser({password});
        if(error) throw error;
        location.replace('/');
      } catch(err) { setMessage(err instanceof Error ? err.message : 'Try again.'); }
      finally {setBusy(false);}
    }}>
      {['password','confirm'].map(name=><label key={name}>{name==='password'?'New password':'Confirm password'}
        <input className="block w-full bg-transparent border rounded-lg p-3" name={name} type="password" autoComplete="new-password" minLength={8} required/></label>)}
      <button disabled={busy} className="rounded-xl bg-blue-600 p-3 text-white">Save password</button>
      <p role="alert">{message}</p>
    </form>}
    <a className="underline" href="/">Return to Vidya</a>
  </main>
}
