import { Remote, type ConnectionState, type PowerMode } from './services/remote';

const hints = {
  Performance: 'Try Bluetooth after 1.5 seconds of Wi-Fi trouble. Retry more often.',
  Balanced: 'Allow 3 seconds for Wi-Fi to recover before trying Bluetooth.',
  Saver: 'Wait 5 seconds before trying Bluetooth. Space out retries and reduce vibrations during holds.',
};

function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  return minutes >= 60 ? Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'
    : minutes ? minutes + 'm ' + seconds % 60 + 's' : seconds + 's';
}

export function setupDiagnostics(current: () => ConnectionState, name: () => string) {
  const dialog = document.querySelector<HTMLDialogElement>('#diagnostics')!;
  const select = dialog.querySelector('select')!;
  const refresh = dialog.querySelector<HTMLButtonElement>('#snapshot')!;
  const rows = dialog.querySelector('dl')!;
  const hint = dialog.querySelector('p')!;
  let serial = 0;
  async function read(mode?: PowerMode) {
    const ticket = ++serial;
    select.disabled = refresh.disabled = true;
    try {
      const data = await Remote.diagnostics({mode});
      if (ticket !== serial) return;
      select.value = data.mode;
      localStorage.setItem('power-mode', data.mode);
      hint.textContent = hints[data.mode];
      const state = current();
      const live = state.state === 'connected';
      rows.replaceChildren();
      function row(key: string, value: string) {
        const label = document.createElement('dt');
        const text = document.createElement('dd');
        label.textContent = key;
        text.textContent = value;
        rows.append(label, text);
      }
      if (data.revision !== state.revision) {
        row('Connection', 'Changed · refresh');
      } else {
        if (live) row('TV', name());
        row('Connection', live ? (state.bluetoothName ? 'Bluetooth' : 'Wi-Fi') : state.state);
        row('Session', data.seconds == null ? '—' : duration(data.seconds));
        row('Last key send', data.sendUs == null ? '—' : data.sendUs < 100 ? '< 0.1 ms' : (data.sendUs / 1000).toFixed(1) + ' ms');
        row('Fallback', data.fallback);
        row('Retries since link', String(data.retries));
        row('Last interruption', data.lastLoss == null ? 'None this run' : duration(data.lastLoss) + ' ago');
      }
      select.disabled = false;
    } catch {
      if (ticket !== serial) return;
      select.value = localStorage.getItem('power-mode') || 'Balanced';
      hint.textContent = 'Could not confirm settings. Tap Refresh to try again.';
      rows.replaceChildren();
    } finally {
      if (ticket === serial) refresh.disabled = false;
    }
  }
  document.getElementById('diagnostics-toggle')!.onclick = () => {
    dialog.showModal();
    void read();
  };
  refresh.onclick = () => void read();
  select.onchange = () => void read(select.value as PowerMode);
  return dialog;
}
