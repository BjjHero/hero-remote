import { timerMarkup } from './sleep-timer';
import { lookPanel } from './personalization';
import { remoteIcon } from './remote-icons';

const gestureGuide = `
  <dl class="gesture-list">
    <div><dt>Navigate</dt><dd>Swipe up, down, left or right. For several steps, make a long swipe and hold at the end.</dd></div>
    <div><dt>Select</dt><dd>Tap once for OK.</dd></div>
    <div><dt>Play or pause</dt><dd>Tap twice quickly with one finger.</dd></div>
    <div><dt>Go back</dt><dd>Tap once with two fingers together.</dd></div>
    <div><dt>Seek</dt><dd>Hold still until the seek prompt appears. Slide left to rewind or right to fast-forward. Lift to stop.</dd></div>
    <div><dt>Switch modes</dt><dd>Hold OK for half a second to open the touchpad. Tap the arrows at the top right to return.</dd></div>
  </dl>
  <p>Adjust sensitivity in Settings. Higher sensitivity needs shorter swipes.</p>
`;

export const appMarkup = `
  <div class="remote">
    <header class="remote-header">
      <div class="brand">
        <span class="brand-mark">${remoteIcon('brand')}</span>
        <div>
          <h1>Hero Remote</h1>
          <p class="tagline">Your TV. Your control.</p>
        </div>
      </div>
      <button id="voice-toggle" class="icon-control" type="button" aria-label="Voice commands" title="Hold for voice options" aria-haspopup="dialog" hidden>
        <svg class="remote-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
          <rect x="9" y="2" width="6" height="12" rx="3"/>
          <path d="M5 10a7 7 0 0 0 14 0M12 17v5M9 22h6"/>
        </svg>
      </button>
      <dialog id="voice-panel" aria-labelledby="voice-title">
        <h2 id="voice-title">Voice commands</h2>
        <div class="voice-modes">
          <button type="button" id="voice-remote" aria-pressed="true">Remote</button>
          <button type="button" id="voice-youtube" aria-pressed="false">YouTube search</button>
        </div>
        <p id="voice-hint">Hold the button and say a command in English.</p>
        <label id="voice-field" hidden><input type="checkbox"> Type into an open search box instead</label>
        <details class="voice-examples">
          <summary>What can I say?</summary>
          <p>“Go home” · “Pause” · “Mute” · “Next video”</p>
          <p>“Turn up the volume by five”<br>“Move right twice, then select”<br>“Channel 105” sends the digits.</p>
          <p>“Open apps” · “Open Netflix” uses a saved shortcut.</p>
          <p>“Find ocean waves on YouTube” uses Wi-Fi. On Bluetooth, open the TV search box and choose YouTube search above.</p>
          <p>Join up to four commands with “then”. Use 1–10 repeats and up to 12 button presses total. Tap Cancel to stop.</p>
        </details>
        <label id="voice-provider" hidden><input id="voice-system" type="checkbox"> Use Android speech recognition. Tap the mic for the dialog. Hold for options. Your provider may send audio online.</label>
        <p id="voice-status" role="status"></p>
        <button id="voice-dialog" type="button" hidden>Open Android speech dialog</button>
        <button id="voice-talk" type="button" disabled>Hold to talk</button>
        <button id="voice-close" type="button" class="quiet">Cancel</button>
      </dialog>
      <button id="settings-toggle" type="button" class="icon-control" aria-label="Settings">
        ${remoteIcon('settings')}
      </button>
    </header>
    <div id="remote-status" class="remote-status" hidden>
      <button type="button" id="remote-device" data-tvs aria-haspopup="dialog" title="Switch TV"></button>
      <button type="button" id="sleep-chip" aria-label="Manage sleep timer" hidden></button>
      <span class="connection-status" role="status">
        <span class="status-dot" aria-hidden="true"></span> <span id="transport">Connected</span>
      </span>
    </div>
    <dialog id="remote-notice" role="alertdialog" aria-labelledby="notice-title" aria-describedby="notice-message">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
        <circle cx="12" cy="12" r="10"/><path d="M12 7v6m0 4h.01"/>
      </svg>
      <h2 id="notice-title"></h2>
      <p id="notice-message"></p>
      <button type="button" autofocus>Got it</button>
    </dialog>

    <dialog id="phone-keyboard" aria-labelledby="keyboard-title">
      <header id="keyboard-handle">
        <h2 id="keyboard-title">TV keyboard</h2>
        <span id="keyboard-link"></span>
        <button type="button" id="keyboard-close" aria-label="Close keyboard">Done</button>
      </header>
      <div class="keyboard-modes" role="group" aria-label="Typing mode">
        <button type="button" id="keyboard-compose">Compose</button>
        <button type="button" id="keyboard-live">Instant</button>
      </div>
      <p id="keyboard-status" role="status"></p>
      <form id="keyboard-form">
        <input type="text" id="keyboard-text" placeholder="Type or paste text" aria-label="Text for TV"
          maxlength="512" autocomplete="off" autocapitalize="none" enterkeyhint="send">
        <button class="primary" type="submit" id="keyboard-send">Send</button>
      </form>
      <div class="keyboard-edits">
        <button type="button" id="keyboard-paste">Paste</button>
        <button type="button" data-edit="BACKSPACE" aria-label="Backspace on TV">${remoteIcon('erase')} Delete</button>
        <button type="button" data-edit="ENTER" aria-label="Enter on TV">Enter ↵</button>
      </div>
      <label id="keyboard-option"><input type="checkbox" id="keyboard-keys"> Send key by key on Wi-Fi</label>
    </dialog>
    <dialog id="tv-picker" aria-labelledby="tv-picker-title"></dialog>
    ${timerMarkup}
    ${lookPanel}
    <dialog id="diagnostics" aria-labelledby="health-title">
      <h2 id="health-title">Connection &amp; battery</h2>
      <label>Power mode
        <select aria-label="Power mode">
          <option>Performance</option>
          <option selected>Balanced</option>
          <option value="Saver">Battery saver</option>
        </select>
      </label>
      <p aria-live="polite"></p>
      <h3>Connection snapshot</h3>
      <dl></dl>
      <small>Send time measures work on this phone. TV response time can vary. Interruptions include all TVs since startup.</small>
      <form method="dialog"><button type="button" id="snapshot">Refresh</button><button>Done</button></form>
    </dialog>
    <dialog id="launcher" aria-labelledby="launcher-title"></dialog>
    <main>
      <section id="remote-controls" class="controls" aria-label="Remote controls" data-screen="remote" hidden>
        <div class="control-row utility">
          <button type="button" class="icon-control" data-key="POWER" aria-label="Power" title="Hold for sleep timer">
            ${remoteIcon('power')}
          </button>
          <button id="youtube" title="Hold for YouTube voice search" type="button" aria-label="Open YouTube on TV" class="icon-control">
            <svg width="29" height="20" viewBox="0 0 23 16" aria-hidden="true">
              <rect width="23" height="16" rx="5" fill="#f03"/><path d="M9 4v8l7-4z" fill="white"/>
            </svg>
          </button>
          <button id="keypad-toggle" type="button" class="icon-control" aria-label="TV keyboard" aria-pressed="false"
            aria-controls="phone-keyboard keypad">
            <span class="labeled-control show-keyboard" aria-hidden="true">${remoteIcon('keyboard')}</span>
            <span class="labeled-control show-keypad" aria-hidden="true">${remoteIcon('keypad')}</span>
            <span class="labeled-control show-arrows" aria-hidden="true">${remoteIcon('arrows')}</span>
          </button>
        </div>

        <div class="pad-area">
          <div id="direction-pad" class="dpad" role="group" aria-label="Directional pad">
            <button type="button" class="direction up" data-key="UP" aria-label="Up" title="Hold to repeat">${remoteIcon('up')}</button>
            <button type="button" class="direction left" data-key="LEFT" aria-label="Left" title="Hold to rewind">${remoteIcon('left')}</button>
            <button type="button" class="ok" data-key="OK" title="Hold for touchpad">OK</button>
            <button type="button" class="direction right" data-key="RIGHT" aria-label="Right" title="Hold to fast-forward">${remoteIcon('right')}</button>
            <button type="button" class="direction down" data-key="DOWN" aria-label="Down" title="Hold to repeat">${remoteIcon('down')}</button>
          </div>
${/* Phone keyboard paused for 1.7
          <div id="letter-pad" role="group" aria-label="On-screen keyboard" hidden>
            <div class="letter-tools">
              <span id="letter-hint" role="status"></span>
              <button id="keyboard-compose" type="button" aria-haspopup="dialog">Type / paste</button>
            </div>
            <div class="letter-row" data-letters></div>
            <div class="letter-row" data-letters></div>
            <div class="letter-row middle" data-letters></div>
            <div class="letter-row">
              <button type="button" id="letter-shift" aria-label="Shift" aria-pressed="false">${remoteIcon('shift')}</button>
              <div data-letters></div>
              <button type="button" data-type="BACKSPACE" aria-label="Backspace">${remoteIcon('erase')}</button>
            </div>
            <div class="letter-row bottom">
              <button type="button" id="letter-symbols">?123</button>
              <button type="button" data-type=" ">Space</button>
              <button type="button" data-type=".">.</button>
              <button type="button" data-type="ENTER">Enter</button>
            </div>
          </div>
*/ ''}
          <div id="touchpad" role="group" aria-label="Touchpad" hidden>
            <button type="button" id="gesture-help" aria-label="Touchpad gesture guide" aria-haspopup="dialog">Touchpad <span aria-hidden="true">?</span></button>
            <svg class="touch-trace" aria-hidden="true" width="100%" height="100%">
              <polyline id="trail" fill="none" stroke-linejoin="round" stroke-linecap="round"/>
              <g id="contact"><circle r="25"/><circle r="16"/><circle r="5"/></g>
              <g id="second-contact"><circle r="25"/><circle r="16"/><circle r="5"/></g>
            </svg>
            <button id="exit-touchpad" type="button" aria-label="Return to directional pad" title="Return to arrows">${remoteIcon('arrows')}</button>
            <div class="touch-compass" aria-hidden="true">
              ${remoteIcon('up')}${remoteIcon('left')}<i></i>${remoteIcon('right')}${remoteIcon('down')}
            </div>
            <span id="touch-hint">Swipe to navigate · Tap to select</span>
          </div>
          <dialog id="gesture-guide" aria-labelledby="guide-title">
            <h2 id="guide-title">Touchpad gestures</h2>
            ${gestureGuide}
            <form method="dialog"><button type="submit">Got it</button></form>
          </dialog>
          <div id="keypad" class="keypad" role="group" aria-label="Numeric keypad" hidden>
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((digit) => `
              <button type="button" data-key="DIGIT_${digit}">${digit}</button>
            `).join('')}
          </div>
        </div>

        <div class="control-row" role="group" aria-label="Navigation">
          <button type="button" class="icon-control" data-key="BACK" aria-label="Back">${remoteIcon('back')}</button>
          <button type="button" class="icon-control" data-key="HOME" aria-label="Home">${remoteIcon('home')}</button>
          <button type="button" class="icon-control" data-key="MENU" aria-label="Menu">${remoteIcon('menu')}</button>
        </div>
        <div class="control-row" role="group" aria-label="Volume">
          <div class="volume-rocker" role="group" aria-label="Volume rocker">
            <button type="button" class="icon-control" data-key="VOLUME_DOWN" aria-label="Volume down">${remoteIcon('volumeDown')}</button>
            <button type="button" class="icon-control" data-key="VOLUME_UP" aria-label="Volume up">${remoteIcon('volumeUp')}</button>
          </div>
          <button type="button" class="icon-control" data-key="MUTE" aria-label="Mute">${remoteIcon('mute')}</button>
        </div>
        <div class="control-row" role="group" aria-label="Playback">
          <button type="button" class="icon-control" data-key="PREVIOUS" aria-label="Previous">${remoteIcon('previous')}</button>
          <button type="button" class="icon-control" data-key="PLAY_PAUSE" aria-label="Play/Pause">${remoteIcon('playPause')}</button>
          <button type="button" class="icon-control" data-key="NEXT" aria-label="Next">${remoteIcon('next')}</button>
        </div>
      </section>

      <section class="connection-screen" data-screen="disconnected" aria-labelledby="disconnected-title" hidden>
        <h2 id="disconnected-title" tabindex="-1">Connect to your TV</h2>
        <p class="connection-note">Connect your phone and Android TV to the same Wi-Fi network.</p>
        <div class="screen-actions">
          <button class="primary" type="button" data-action="discover">Discover devices</button>
          <button type="button" data-action="manual">Connect using IP</button>
          <button type="button" data-action="reconnect-bluetooth" hidden>Reconnect via Bluetooth</button>
          <button type="button" data-action="bluetooth">Connect via Bluetooth</button>
          <button type="button" data-tvs aria-haspopup="dialog">My TVs</button>
          <button id="retry-last" type="button" data-action="retry-last">Retry last device</button>
        </div>
      </section>

      <section class="connection-screen" data-screen="discovery" aria-labelledby="discovery-title" hidden>
        <h2 id="discovery-title" tabindex="-1">Discover devices</h2>
        <div class="scan-summary">
          <span id="scan-spinner" class="spinner" aria-hidden="true" hidden></span>
          <p id="discovery-status" class="connection-note" role="status"></p>
        </div>
        <p id="discovery-count" class="connection-note" aria-live="polite">0 devices found</p>
        <ul id="discovery-results" aria-label="Discovered devices"></ul>
        <div class="screen-actions">
          <button id="scan-cancel" type="button" data-action="stop-scan">Cancel scan</button>
          <button id="scan-retry" class="primary" type="button" data-action="scan">Scan again</button>
          <button type="button" data-action="manual">Connect using IP</button>
          <button type="button" data-action="reconnect-bluetooth" hidden>Reconnect via Bluetooth</button>
          <button type="button" data-action="bluetooth">Connect via Bluetooth</button>
          <button class="quiet" type="button" data-action="back">Back</button>
        </div>
      </section>

      <section class="connection-screen" data-screen="manual" aria-labelledby="manual-title" hidden>
        <h2 id="manual-title" tabindex="-1">Connect using IP</h2>
        <form id="manual-form" class="screen-actions">
          <label for="host">TV IP address</label>
          <input id="host" type="text" placeholder="TV IP address" inputmode="url"
            autocomplete="off" autocapitalize="off" spellcheck="false" required />
          <p id="manual-status" class="connection-note" role="status"></p>
          <button class="primary" type="submit">Connect to paired TV</button>
          <button type="button" data-action="pair-manual">Pair TV</button>
          <button type="button" data-action="probe">Test connection</button>
          <button class="quiet" type="button" data-action="back">Back</button>
        </form>
      </section>

      <section class="connection-screen" data-screen="connecting" aria-labelledby="connecting-title" hidden>
        <h2 id="connecting-title" tabindex="-1">Connecting</h2>
        <div class="scan-summary">
          <span class="spinner" aria-hidden="true"></span>
          <p id="connecting-status" class="connection-note" role="status"></p>
        </div>
        <div class="screen-actions">
          <button type="button" data-action="reconnect-bluetooth" hidden>Reconnect via Bluetooth</button>
          <button type="button" data-action="bluetooth">Connect via Bluetooth</button>
          <button type="button" data-action="cancel-connection">Cancel</button>
        </div>
      </section>

      <section class="connection-screen" data-screen="pairing" aria-labelledby="pairing-title" hidden>
        <h2 id="pairing-title" tabindex="-1">Pair your TV</h2>
        <p id="pairing-status" class="connection-note" role="status"></p>
        <form id="pairing-form" class="screen-actions" hidden>
          <label for="code">Six-character code shown on the TV</label>
          <input id="code" type="text" maxlength="6" autocomplete="off" autocorrect="off"
            autocapitalize="characters" spellcheck="false" required />
          <button class="primary" type="submit">Submit code</button>
        </form>
        <div class="screen-actions">
          <button type="button" data-action="cancel-connection">Cancel pairing</button>
        </div>
      </section>

      <section id="connection-result" data-screen="result" aria-labelledby="result-title" role="status" hidden>
        <div class="result-body">
          <span class="success-mark">
            ${remoteIcon('check')}
            <svg class="remote-icon result-cross" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>
          </span>
          <h2 id="result-title" tabindex="-1"></h2>
          <p id="result-detail"></p>
          <div class="result-track" aria-hidden="true"></div>
        </div>
      </section>

      <section class="connection-screen" data-screen="failure" aria-labelledby="failure-title" hidden>
        <h2 id="failure-title" tabindex="-1">Could not connect</h2>
        <p id="failure-status" class="connection-note" role="status"></p>
        <p id="retry-status" class="connection-note" hidden>Hero Remote is retrying automatically.</p>
        <div class="screen-actions">
          <button type="button" data-tvs aria-haspopup="dialog">My TVs</button>
          <button id="retry-attempt" class="primary" type="button" data-action="retry-attempt">Try again</button>
          <button id="pair-attempt" type="button" data-action="pair-attempt">Pair TV</button>
          <button type="button" data-action="discover">Discover devices</button>
          <button type="button" data-action="manual">Connect using IP</button>
          <button type="button" data-action="reconnect-bluetooth" hidden>Reconnect via Bluetooth</button>
          <button type="button" data-action="bluetooth">Connect via Bluetooth</button>
          <button class="quiet" type="button" data-action="cancel-connection">Back</button>
        </div>
      </section>

      <section class="connection-screen" data-screen="settings" aria-labelledby="settings-title" hidden>
        <h2 id="settings-title" tabindex="-1">Settings</h2>
        <div id="connection-choice" hidden>
          <div class="transport-choice" role="group" aria-label="Connection settings" aria-describedby="connection-help">
            <button id="use-wifi" type="button" aria-pressed="false" data-action="use-wifi">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 8q10-9 20 0M5.5 12q6.5-6 13 0M9 16q3-3 6 0M12 20h.01"/></svg>
              Wi-Fi
            </button>
            <button id="use-bluetooth" type="button" aria-pressed="false" data-action="use-bluetooth">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6l13 11-6 5V2l6 5L5 18"/></svg>
              Bluetooth
            </button>
          </div>
          <p class="connection-note" id="connection-help"></p>
        </div>
        <dl class="device-details">
          <dt>Current device</dt><dd id="settings-device"></dd>
          <dt id="address-label">IP address</dt><dd id="settings-address"></dd>
          <dt>Connection status</dt><dd id="settings-connection"></dd>
          <dt>Version</dt><dd id="settings-version">—</dd>
        </dl>
        <p id="settings-status" class="connection-note" role="status"></p>
        <div class="screen-actions">
          <div id="wifi-actions" class="screen-actions">
            <button type="button" class="primary" data-action="switch-wifi" id="switch-wifi" hidden>Connect via Wi-Fi</button>
            <button type="button" data-action="discover">Discover devices</button>
            <button type="button" data-action="manual">Connect using IP</button>
          </div>
          <div id="bt-actions" class="screen-actions" hidden>
            <button type="button" class="primary" data-action="reconnect-bluetooth" hidden>Reconnect via Bluetooth</button>
            <button type="button" data-action="bluetooth">Discover devices</button>
          </div>
          <button type="button" id="fallback" aria-pressed="true" hidden>Automatic fallback · On</button>
          <button type="button" id="sleep-settings" aria-haspopup="dialog" hidden>Sleep timer</button>
          <button type="button" data-tvs aria-haspopup="dialog">My TVs</button>
          <button type="button" id="diagnostics-toggle" aria-haspopup="dialog">Connection &amp; battery${remoteIcon('right')}</button>
          <button type="button" id="personalize" aria-haspopup="dialog">Personalization${remoteIcon('right')}</button>
          <label class="touch-setting">Touchpad sensitivity
            <select id="touch-sensitivity">
              <option value="low">Low</option>
              <option value="normal">Normal</option>
              <option value="high">High</option>
            </select>
          </label>
          <details>
            <summary>Touchpad gestures</summary>
            ${gestureGuide}
          </details>
          <button id="disconnect" type="button" data-action="disconnect">Disconnect</button>
          <details>
            <summary>About</summary>
            <p>Hero Remote · Graphite Edition</p>
            <p>
              <span>Designed &amp; engineered by BjjHero.</span><br />
              <a href="https://bjjhero.dev" rel="noreferrer">bjjhero.dev</a>
            </p>
            <p>Control your Android TV over Wi-Fi or Bluetooth.</p>
          </details>
          <button class="quiet" type="button" data-action="home">Done</button>
        </div>
      </section>
    </main>

    <footer>No ads. No accounts. No servers.</footer>
  </div>
`;
