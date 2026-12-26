import { file } from './files';
import { SPEAKER, type Who } from './story';
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** On-screen panels: coins, current goal, fence health, banners, off-screen goal arrow. */
export class Hud {
  private coins = $('coin-n');
  private coinBox = $('coins');
  private qNum = $('q-num');
  private level = $('level');
  private stoneN = $('stone-n');
  private reserveN = $('reserve-n');
  private stoneKey = '';
  private levelText = '';
  private qText = $('q-text');
  private qBar = $('q-bar');
  private qFill = $('q-fill');
  private quest = $('quest');
  private fence = $('fence');
  private upBtn = $('upgrade');
  private upT = $('up-t');
  private upC = $('up-c');
  private upKey = '';
  onUpgrade: () => void = () => undefined;
  private stockN = $('stock-n');
  private stockKey = '';
  private waveBox = $('wave');
  private waveT = $('wave-t');
  private waveS = $('wave-s');
  private waveFill = $('wave-fill');
  private waveKey = '';
  private boss = $('boss');
  private bossFill = $('boss-fill');
  private fenceFill = $('fence-fill');
  private banner = $('banner');
  private edge = $('edge');
  private flashEl = $('flash');
  private shown = -1;
  private qKey = '';
  private bannerT = 0;
  private story = $('story');
  private storyT = 0;
  private waiting: [string, string, string, Who?][] = [];

  setCoins(n: number) {
    const v = Math.floor(n);
    if (v === this.shown) return;
    if (v > this.shown && this.shown >= 0) {
      this.coinBox.classList.remove('bump');
      void this.coinBox.offsetWidth;
      this.coinBox.classList.add('bump');
    }
    this.shown = v;
    this.coins.textContent = v >= 10000 ? `${(v / 1000).toFixed(1)}k` : String(v);
  }

  setQuest(num: number, text: string, progress: number | null) {
    const key = `${num}|${text}`;
    if (key !== this.qKey) {
      this.qKey = key;
      this.qNum.textContent = String(num);
      this.qText.textContent = text;
      this.quest.classList.remove('new');
      void this.quest.offsetWidth;
      this.quest.classList.add('new');
    }
    this.qBar.classList.toggle('hidden', progress === null);
    if (progress !== null) this.qFill.style.width = `${Math.round(progress * 100)}%`;
  }

  setStone(stock: number, reserve: number | null) {
    const r = reserve === null ? 'no quarry yet' : reserve >= 10000 ? `${Math.floor(reserve / 1000)}k left` : `${Math.max(0, reserve).toLocaleString('en-US')} left`;
    const key = `${stock}|${r}`;
    if (key === this.stoneKey) return;
    this.stoneKey = key;
    this.stoneN.textContent = String(stock);
    this.reserveN.textContent = r;
  }

  /** The Upgrade button: what it upgrades and the price, or hidden. */
  setUpgrade(label: string | null, coins: number, iron: number, ok: boolean) {
    const key = label === null ? '' : `${label}|${coins}|${iron}|${ok}`;
    if (key === this.upKey) return;
    if (!this.upKey && key) {
      this.upBtn.onclick = (e) => {
        e.stopPropagation();
        this.onUpgrade();
      };
    }
    this.upKey = key;
    this.upBtn.classList.toggle('hidden', label === null);
    if (label === null) return;
    this.upT.textContent = label;
    this.upC.textContent = `${coins} coins` + (iron ? ` \u00b7 ${iron} iron` : '');
    this.upBtn.classList.toggle('short', !ok);
  }

  setStock(iron: number, spears: number, villagers = 0) {
    const key = `${iron}|${spears}|${villagers}`;
    if (key === this.stockKey) return;
    this.stockKey = key;
    this.stockN.textContent = `iron ${iron} \u00b7 spears ${spears}` + (villagers ? ` \u00b7 villagers ${villagers}` : '');
  }

  setLevel(text: string) {
    if (text === this.levelText) return;
    this.levelText = text;
    this.level.textContent = text;
  }

  /** Big panel at the bottom: the current wave and how much is left, or the countdown to the next. */
  setWave(title: string, sub: string, k: number | null, urgent: boolean) {
    const key = `${title}|${sub}|${urgent}`;
    if (key !== this.waveKey) {
      this.waveKey = key;
      this.waveT.textContent = title;
      this.waveS.textContent = sub;
      this.waveBox.classList.toggle('urgent', urgent);
    }
    this.waveFill.style.width = k === null ? '100%' : `${Math.round(k * 100)}%`;
  }

  setBoss(k: number | null) {
    this.boss.classList.toggle('hidden', k === null);
    if (k !== null) this.bossFill.style.width = `${Math.max(0, k) * 100}%`;
  }

  setFence(hp: number | null) {
    this.fence.classList.toggle('hidden', hp === null);
    if (hp !== null) {
      this.fenceFill.style.width = `${Math.max(0, hp)}%`;
      this.fence.classList.toggle('low', hp < 35);
    }
  }

  /** A story card at the bottom of the screen; it goes after a while or when tapped. */
  showStory(tag: string, title: string, text: string, who?: Who) {
    // one at a time: the next waits until this one has been read
    if (this.storyT > 0) {
      this.waiting.push([tag, title, text, who]);
      return;
    }
    const face = this.story.querySelector('img')!;
    face.classList.toggle('hidden', !who);
    if (who) {
      face.src = file(`fx/face_${who}.webp`);
      tag = `${SPEAKER[who]} · ${tag}`;
    }
    this.story.querySelector('small')!.textContent = tag;
    this.story.querySelector('h3')!.textContent = title;
    this.story.querySelector('p')!.textContent = text;
    this.story.classList.add('on');
    this.storyT = 9 + text.length / 22;
    this.story.querySelector('button')!.onclick = () => this.hideStory();
  }
  hideStory() {
    this.story.classList.remove('on');
    this.storyT = 0;
    const next = this.waiting.shift();
    if (next) setTimeout(() => this.showStory(...next), 700);
  }

  showBanner(title: string, sub = '', secs = 2.6) {
    this.banner.querySelector('h2')!.textContent = title;
    this.banner.querySelector('p')!.textContent = sub;
    this.banner.classList.remove('on');
    void this.banner.offsetWidth;
    this.banner.classList.add('on');
    this.bannerT = secs;
  }

  tick(dt: number) {
    if (this.storyT > 0) {
      this.storyT -= dt;
      if (this.storyT <= 0) this.hideStory();
    }
    if (this.bannerT > 0) {
      this.bannerT -= dt;
      if (this.bannerT <= 0) this.banner.classList.remove('on');
    }
  }

  /** Arrow at the screen edge pointing at an off-screen goal. */
  setEdge(x: number, y: number, angle: number, show: boolean) {
    this.edge.classList.toggle('on', show);
    // clear of the order book, where there is room beside it
    if (show && innerWidth > 700 && document.querySelector('#orders.on.open')) x = Math.max(x, 262);
    if (show) this.edge.style.transform = `translate(${x}px, ${y}px) rotate(${angle}rad)`;
  }

  flash() {
    this.flashEl.classList.remove('on');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('on');
  }
}
