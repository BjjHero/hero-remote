import type { RemoteKey } from './remote';

type Command = RemoteKey | 'YOUTUBE';
const phrases = new Map<string, Command>();
function add(key: Command, ...words: string[]) {
  for (const word of words) phrases.set(word, key);
}

add('UP', 'up', 'go up');
add('DOWN', 'down', 'go down');
add('LEFT', 'left', 'go left');
add('RIGHT', 'right', 'go right');
add('OK', 'ok', 'okay', 'select', 'enter');
add('HOME', 'home', 'go home');
add('BACK', 'back', 'go back');
add('MENU', 'menu', 'open menu');
add('VOLUME_UP', 'volume up', 'louder', 'turn up the volume');
add('VOLUME_DOWN', 'volume down', 'quieter', 'turn down the volume');
add('MUTE', 'mute', 'unmute');
add('PLAY_PAUSE', 'play', 'pause', 'resume', 'play pause');
add('NEXT', 'next', 'next video');
add('PREVIOUS', 'previous', 'previous video');
add('YOUTUBE', 'youtube', 'you tube', 'open youtube', 'open you tube');
['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']
  .forEach((word, n) => add(('DIGIT_' + n) as RemoteKey, word, String(n), 'number ' + word, 'number ' + n));

export function voiceCommand(text: string): Command | undefined {
  return phrases.get(text.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' '));
}

const counts = ['zero','one','two','three','four','five','six','seven','eight','nine','ten'];
const repeatable = new Set<RemoteKey>(['LEFT','RIGHT','UP','DOWN','BACK','VOLUME_UP','VOLUME_DOWN','NEXT','PREVIOUS']);

function keysFor(part: string): RemoteKey[] | undefined {
  const channel = /^(?:channel|go to channel|switch to channel|enter number) (.+)$/.exec(part);
  if (channel) {
    const digits = channel[1].split(' ').map(word => {
      const n = counts.indexOf(word);
      return n >= 0 && n < 10 ? String(n) : word;
    }).join('');
    if (!/^\d{1,4}$/.test(digits)) return;
    return [...digits].map(digit => ('DIGIT_' + digit) as RemoteKey);
  }
  const normalized = part
    .replace(/^(?:move|scroll|go) (left|right|up|down|back)\b/, '$1')
    .replace(/^turn (?:the )?volume (up|down)\b/, 'volume $1')
    .replace(/^(?:raise|increase) (?:the )?volume\b/, 'volume up')
    .replace(/^(?:lower|decrease|reduce) (?:the )?volume\b/, 'volume down')
    .replace(/^turn (up|down) (?:the )?volume\b/, 'volume $1')
    .replace(/^press (ok|okay|select|back|menu|home)$/, '$1')
    .replace(/^go (?:to )?(?:the )?home screen$/, 'home')
    .replace(/^(pause|resume) (?:the )?(?:video|playback)$/, '$1')
    .replace(/ twice$/, ' 2 times');
  const single = voiceCommand(normalized);
  if (single && single !== 'YOUTUBE') return [single];
  const repeated = /^(.+?) (?:by )?(\w+)(?: times?| steps?| levels?| places?)?$/.exec(normalized);
  if (!repeated) return;
  const key = voiceCommand(repeated[1]);
  const count = /^\d{1,2}$/.test(repeated[2]) ? Number(repeated[2]) : counts.indexOf(repeated[2]);
  if (!key || key === 'YOUTUBE' || !repeatable.has(key) || count < 1 || count > 10) return;
  return Array<RemoteKey>(count).fill(key);
}

export type VoicePlan = { keys: RemoteKey[] } | { favorite: string } | 'YOUTUBE' | 'APPS';

export function voicePlan(text: string): VoicePlan | undefined {
  const phrase = text.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ')
    .replace(/^please /, '').replace(/,? please$/, '');
  if (voiceCommand(phrase) === 'YOUTUBE') return 'YOUTUBE';
  if (/^(?:open|show) (?:my |tv )?apps$/.test(phrase)) return 'APPS';
  const parts = phrase.split(/,? (?:and then|then|and) /);
  const keys: RemoteKey[] = [];
  if (parts.length > 4) return;
  for (const part of parts) {
    const steps = keysFor(part);
    if (!steps) {
      const app = /^(?:open|launch|start) (?:favorite )?(.+)$/.exec(phrase);
      if (app && !/\bthen\b/.test(phrase)) return { favorite: app[1] };
      return;
    }
    keys.push(...steps);
  }
  if (keys.length <= 12) return { keys };
}

export function youtubeQuery(text: string) {
  const phrase = text.trim().replace(/^please\s+/i, '');
  return /^search (?:you ?tube)(?: for)?\s+(.+)$/i.exec(phrase)?.[1]
    ?? /^(?:search for|play|find|watch) (.+) on you ?tube[.!?]*$/i.exec(phrase)?.[1];
}
