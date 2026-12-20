import './styles.css';

declare global {
  interface Window { vidyaConfig: {url:string, key:string} }
}

async function start() {
  const root = document.getElementById('root')!;
  root.innerHTML = '<p role="status" class="text-center p-12">Connecting to Vidya…</p>';
  try {
    const base = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');
    const response = await fetch(base + '/config', {cache:'no-store', signal:AbortSignal.timeout(20000)});
    if (!response.ok) throw new Error('Server configuration unavailable');
    window.vidyaConfig = await response.json();
    if (!window.vidyaConfig.url || !window.vidyaConfig.key) throw new Error();
    await import('./index');
  } catch {
    root.innerHTML = '<main class="max-w-md mx-auto p-8 mt-20 border rounded-2xl"><h1 class="text-xl font-bold">Vidya could not start</h1><p class="my-4">Check your connection and retry. If this continues, the administrator should check /api/config and the Supabase project settings.</p><button class="bg-blue-600 text-white rounded-lg px-4 py-2">Retry</button></main>';
    root.querySelector('button')!.onclick = () => location.reload();
  }
}
void start();
