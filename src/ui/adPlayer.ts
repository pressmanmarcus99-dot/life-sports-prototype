// Video commercials. They cannot be skipped or closed until they finish; the Ad-Free Pass (bought in the phone Store) removes them.
export const AD_VIDEOS = ['bets', 'bnb', 'ticket', 'burger', 'arena', 'realty'] as const;
export type AdVideo = (typeof AD_VIDEOS)[number];
export const AD_FREE_PRICE = 400;
/** Minimum quiet time between two ad breaks (ms). */
export const AD_COOLDOWN = 150_000;

/** Which commercial to show: rotates, never repeats the last one, and skips the ticket ad once you own the ticket. */
export function pickAd(last: string, haveTicket: boolean, salt: number): AdVideo {
  const list = AD_VIDEOS.filter((v) => v !== last && !(v === 'ticket' && haveTicket));
  return list[Math.abs(Math.floor(salt)) % list.length];
}

const CSS = `
#w-ad{position:fixed;inset:0;z-index:90;background:#000;display:flex;align-items:center;justify-content:center;flex-direction:column;font:600 13px system-ui,sans-serif;color:#fff}
#w-ad video{max-width:100%;max-height:82vh;aspect-ratio:16/9;background:#000;pointer-events:none}
#w-ad .ad-bar{display:flex;gap:14px;align-items:center;justify-content:center;margin-top:10px;flex-wrap:wrap}
#w-ad button{font:inherit;color:#10141c;background:#ffd54a;border:0;border-radius:18px;padding:8px 16px;cursor:pointer;font-weight:800}
#w-ad button:disabled{opacity:.5;cursor:default}
#w-ad .ad-count{background:#ffffff22;border-radius:12px;padding:4px 10px}
#w-ad .ad-msg{color:#ffb4a8;min-height:1.2em}
`;

export class AdPlayer {
  private box: HTMLElement | null = null;
  /** True while a commercial is on screen: the game ignores keys and clicks meanwhile. */
  get active(): boolean {
    return !!this.box;
  }

  /**
   * Play a commercial. `buyPass` is called when the player taps the Ad-Free Pass button and returns an error message,
   * or null once the pass is bought (the ad then ends at once).
   */
  play(id: AdVideo, buyPass: () => string | null, done: () => void): void {
    if (this.box) return;
    if (!document.getElementById('w-ad-css')) {
      const st = document.createElement('style');
      st.id = 'w-ad-css';
      st.textContent = CSS;
      document.head.append(st);
    }
    const box = document.createElement('div');
    box.id = 'w-ad';
    const v = document.createElement('video');
    v.src = `ads/${id}.mp4`;
    v.autoplay = true;
    v.playsInline = true;
    v.controls = false;
    v.disablePictureInPicture = true;
    const bar = document.createElement('div');
    bar.className = 'ad-bar';
    const count = document.createElement('span');
    count.className = 'ad-count';
    count.textContent = 'Ad · loading…';
    const pass = document.createElement('button');
    pass.id = 'w-ad-pass';
    pass.textContent = `Remove ads forever · Ad-Free Pass $${AD_FREE_PRICE}`;
    const msg = document.createElement('span');
    msg.className = 'ad-msg';
    bar.append(count, pass, msg);
    box.append(v, bar);
    document.body.append(box);
    this.box = box;
    let finished = false;
    const finish = (): void => {
      if (finished) return;
      finished = true;
      box.remove();
      this.box = null;
      done();
    };
    v.addEventListener('ended', finish);
    v.addEventListener('error', () => setTimeout(finish, 1200)); // a missing file must never lock the game
    // no pausing: the ad plays through
    v.addEventListener('pause', () => {
      if (!finished && !v.ended) void v.play().catch(() => undefined);
    });
    v.addEventListener('timeupdate', () => {
      const left = Math.max(0, Math.ceil((v.duration || 12) - v.currentTime));
      count.textContent = `Ad · ${left}s`;
    });
    pass.addEventListener('click', () => {
      const err = buyPass();
      if (err) msg.textContent = err;
      else {
        v.pause();
        finish();
      }
    });
    v.muted = false;
    void v.play().catch(() => {
      // the browser refused sound: play it silently rather than not at all
      v.muted = true;
      void v.play().catch(() => undefined);
    });
  }
}
