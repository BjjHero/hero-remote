import { remoteIcon } from './remote-icons';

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
      <button id="settings-toggle" type="button" class="icon-control" aria-label="Settings">
        ${remoteIcon('settings')}
      </button>
    </header>
    <div id="remote-status" class="remote-status" hidden>
      <span id="remote-device"></span>
      <span class="connection-status" role="status">
        <span class="status-dot" aria-hidden="true"></span> Connected
      </span>
    </div>
    <p id="connection-note" class="connection-note" role="status" hidden></p>

    <main>
      <section id="remote-controls" class="controls" aria-label="Remote controls" data-screen="remote" hidden>
        <div class="control-row utility">
          <button type="button" class="labeled-control" data-key="POWER">
            ${remoteIcon('power')} Power
          </button>
          <button id="keypad-toggle" type="button" class="quiet" aria-label="Numeric keypad" aria-pressed="false"
            aria-controls="keypad">
            <span class="labeled-control show-keypad" aria-hidden="true">${remoteIcon('keypad')} 123</span>
            <span class="labeled-control show-arrows" aria-hidden="true">${remoteIcon('arrows')} Arrows</span>
          </button>
        </div>

        <div class="pad-area">
          <div id="direction-pad" class="dpad" role="group" aria-label="Directional pad">
            <button type="button" class="direction up" data-key="UP" aria-label="Up">${remoteIcon('up')}</button>
            <button type="button" class="direction left" data-key="LEFT" aria-label="Left">${remoteIcon('left')}</button>
            <button type="button" class="ok" data-key="OK">OK</button>
            <button type="button" class="direction right" data-key="RIGHT" aria-label="Right">${remoteIcon('right')}</button>
            <button type="button" class="direction down" data-key="DOWN" aria-label="Down">${remoteIcon('down')}</button>
          </div>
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

      <section class="connection-screen" data-screen="success" aria-labelledby="success-title" hidden>
        <span class="success-mark">${remoteIcon('check')}</span>
        <h2 id="success-title" tabindex="-1">Connected</h2>
        <p id="success-device" class="connection-note" role="status"></p>
      </section>

      <section class="connection-screen" data-screen="failure" aria-labelledby="failure-title" hidden>
        <h2 id="failure-title" tabindex="-1">Could not connect</h2>
        <p id="failure-status" class="connection-note" role="status"></p>
        <p id="retry-status" class="connection-note" hidden>Hero Remote is retrying automatically.</p>
        <div class="screen-actions">
          <button id="retry-attempt" class="primary" type="button" data-action="retry-attempt">Try again</button>
          <button id="pair-attempt" type="button" data-action="pair-attempt">Pair TV</button>
          <button type="button" data-action="discover">Discover devices</button>
          <button type="button" data-action="manual">Connect using IP</button>
          <button class="quiet" type="button" data-action="cancel-connection">Back</button>
        </div>
      </section>

      <section class="connection-screen" data-screen="settings" aria-labelledby="settings-title" hidden>
        <h2 id="settings-title" tabindex="-1">Settings</h2>
        <dl class="device-details">
          <dt>Current device</dt><dd id="settings-device"></dd>
          <dt>IP address</dt><dd id="settings-address"></dd>
          <dt>Connection status</dt><dd id="settings-connection"></dd>
          <dt>Version</dt><dd id="settings-version">—</dd>
        </dl>
        <p id="settings-status" class="connection-note" role="status"></p>
        <div class="screen-actions">
          <button type="button" data-action="discover">Discover devices</button>
          <button type="button" data-action="manual">Connect using IP</button>
          <button id="disconnect" type="button" data-action="disconnect">Disconnect</button>
          <details>
            <summary>About</summary>
            <p>Hero Remote · Graphite Edition</p>
            <p>
              <span>Designed &amp; engineered by BjjHero.</span><br />
              <a href="https://bjjhero.dev" rel="noreferrer">bjjhero.dev</a>
            </p>
            <p>Control your Android TV over your local Wi-Fi.</p>
          </details>
          <button class="quiet" type="button" data-action="home">Done</button>
        </div>
      </section>
    </main>

    <footer>No ads. No accounts. No servers.</footer>
  </div>
`;
