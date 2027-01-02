/** Everything that is written in a clip, in the player's language. */
export interface Words {
  /** Above the headline, small. */
  over: string;
  headline: string;
  /** What it cost, as numbers that count up. */
  numbers: readonly { value: number; label: string }[];
  game: string;
  /** Under the name of the game at the end. */
  call: string;
  rtl: boolean;
  /** Writes a number as the language does. */
  number(value: number): string;
}

/** Seconds of the clip at which the cuts come that titles belong to. */
export interface Marks { opening: number; drop: number; after: number; end: number; length: number }

/** The picture is laid out on this width, and drawn at any. */
const WIDTH = 1080;
const HEIGHT = 1920;
const AMBER = "#F2A900";
const LIGHT = "#FFFFFF";
/** Apps write their own things over the edges of an upright video, most of all at the bottom and on the right. */
const SAFE = { top: 250, side: 90 };

const clamp = (value: number): number => Math.min(1, Math.max(0, value));
const out = (t: number): number => 1 - (1 - clamp(t)) ** 3;

/** Draws the last touch over every picture: a darker rim, the flash of the moment, and the titles. */
export class Titles {
  readonly #to: CanvasRenderingContext2D;
  readonly #words: Words;
  readonly #marks: Marks;
  readonly #text: string;
  readonly #name: string;
  readonly #rim: CanvasGradient;
  readonly #sky: CanvasGradient;
  readonly #shade: CanvasGradient;

  private constructor(to: CanvasRenderingContext2D, words: Words, marks: Marks) {
    this.#to = to;
    this.#words = words;
    this.#marks = marks;
    this.#text = words.rtl ? '"Almarai", "Alegreya Sans"' : '"Alegreya Sans"';
    this.#name = words.rtl ? '"Aref Ruqaa"' : '"Almendra"';
    this.#rim = to.createRadialGradient(WIDTH / 2, HEIGHT * 0.5, HEIGHT * 0.3, WIDTH / 2, HEIGHT * 0.5, HEIGHT * 0.66);
    this.#rim.addColorStop(0, "rgb(10 8 6 / 0)");
    this.#rim.addColorStop(1, "rgb(10 8 6 / 0.42)");
    this.#sky = to.createLinearGradient(0, 0, 0, HEIGHT);
    for (const [at, color] of [[0, "rgb(64 118 190 / 0.5)"], [0.45, "rgb(110 128 150 / 0)"], [1, "rgb(120 84 60 / 0.25)"]] as const) this.#sky.addColorStop(at, color);
    this.#shade = to.createLinearGradient(0, 0, 0, HEIGHT * 0.5);
    for (const [at, color] of [[0, "rgb(10 8 6 / 0.5)"], [0.6, "rgb(10 8 6 / 0.34)"], [1, "rgb(10 8 6 / 0)"]] as const) this.#shade.addColorStop(at, color);
  }

  /** Waits for the fonts, which a canvas does not ask for by itself. */
  static async open(to: CanvasRenderingContext2D, words: Words, marks: Marks): Promise<Titles> {
    const titles = new Titles(to, words, marks);
    await Promise.all([[`700 80px ${titles.#text}`, words.headline + words.over + words.call], [`500 80px ${titles.#text}`, words.call], [`700 80px ${titles.#name}`, words.game]].map(([font, text]) => document.fonts.load(font!, text)));
    return titles;
  }

  draw(second: number): void {
    const { canvas } = this.#to;
    const to = this.#to;
    to.save();
    to.scale(canvas.width / WIDTH, canvas.height / HEIGHT);
    // The colors of a film: a cooler sky over warm sand.
    to.globalCompositeOperation = "soft-light";
    this.#fill(this.#sky);
    to.globalCompositeOperation = "source-over";
    this.#fill(this.#rim);
    const flash = second - this.#marks.drop;
    if (flash >= 0 && flash < 0.35) this.#fill(`rgb(255 240 214 / ${0.5 * (1 - flash / 0.35) ** 2})`);
    to.textAlign = "center";
    to.textBaseline = "alphabetic";
    to.direction = this.#words.rtl ? "rtl" : "ltr";
    this.#headline(second);
    this.#numbers(second);
    this.#ending(second);
    to.restore();
  }

  #fill(style: string | CanvasGradient): void { this.#to.fillStyle = style; this.#to.fillRect(0, 0, WIDTH, HEIGHT); }

  /** Darkens what is behind a text: sand and a pale sky swallow amber letters. */
  #darken(shown: number): void {
    if (shown <= 0) return;
    this.#to.globalAlpha = clamp(shown);
    this.#fill(this.#shade);
    this.#to.globalAlpha = 1;
  }

  /** One line that rises out of nothing and leaves the same way. `shown` goes from 0 to 1. */
  #line(text: string, y: number, font: string, size: number, color: string, shown: number, spacing = 0): void {
    if (shown <= 0) return;
    const to = this.#to;
    to.save();
    to.font = `${font.replace("{}", `${size}px`)}`;
    // Arabic letters hold hands, so nothing may come between them.
    to.letterSpacing = this.#words.rtl ? "0px" : `${spacing}px`;
    to.beginPath();
    to.rect(0, y - size * 1.25, WIDTH, size * 1.7);
    to.clip();
    to.globalAlpha = clamp(shown * 1.4);
    to.shadowColor = "rgb(8 6 4 / 0.75)";
    to.shadowBlur = size * 0.35 * (this.#to.canvas.width / WIDTH);
    to.fillStyle = color;
    to.fillText(text, WIDTH / 2 + (this.#words.rtl ? 0 : spacing / 2), y + (1 - out(shown)) * size * 0.9, WIDTH - SAFE.side * 2);
    to.restore();
  }

  #headline(second: number): void {
    const { opening } = this.#marks;
    const at = (delay: number): number => Math.min((second - 0.35 - delay) / 0.45, (opening - 0.1 - second) / 0.25);
    this.#darken(at(0));
    const lines = this.#wrap(this.#words.headline, 128);
    const size = lines.length > 2 ? 104 : 128;
    this.#line(this.#words.over, SAFE.top + 40, `700 {} ${this.#text}`, 46, AMBER, at(0), 7);
    lines.forEach((line, i) => this.#line(line, SAFE.top + 60 + size * 1.02 * (i + 1), `700 {} ${this.#text}`, size, LIGHT, at(0.14 + i * 0.12), 2));
  }

  #numbers(second: number): void {
    const { after, end } = this.#marks;
    const { numbers, number } = this.#words;
    if (numbers.length) this.#darken(Math.min((second - after - 0.25) / 0.4, (end - 0.1 - second) / 0.25));
    numbers.forEach(({ value, label }, i) => {
      const at = Math.min((second - after - 0.25 - i * 0.45) / 0.4, (end - 0.1 - second) / 0.25);
      const counted = Math.round(value * out((second - after - 0.25 - i * 0.45) / 1.1));
      const y = SAFE.top + 130 + i * 250;
      this.#line(number(counted), y, `700 {} ${this.#text}`, 170, i ? LIGHT : AMBER, at);
      this.#line(label, y + 66, `700 {} ${this.#text}`, 48, LIGHT, at, 3);
    });
  }

  #ending(second: number): void {
    const since = second - this.#marks.end;
    if (since <= 0) return;
    this.#fill(`rgb(9 8 8 / ${0.36 * out(since / 1.2)})`);
    const { game, call, rtl } = this.#words;
    const lines = this.#wrap(game, 190, this.#name);
    lines.forEach((line, i) => this.#line(line, HEIGHT * 0.42 + (i - lines.length / 2) * 190 + 120, `700 {} ${this.#name}`, rtl ? 170 : 190, LIGHT, (since - 0.5 - i * 0.15) / 0.7));
    const y = HEIGHT * 0.42 + (lines.length / 2) * 190 + 20;
    const wide = 220 * out((since - 1.1) / 0.8);
    this.#to.fillStyle = AMBER;
    this.#to.fillRect(WIDTH / 2 - wide, y, wide * 2, 5);
    this.#line(call, y + 90, `500 {} ${this.#text}`, 58, LIGHT, (since - 1.5) / 0.6, 1);
  }

  /** Breaks a text into lines of about the same width. */
  #wrap(text: string, size: number, family = this.#text): string[] {
    const to = this.#to;
    to.font = `700 ${size}px ${family}`;
    const words = text.split(" ");
    const measure = (line: string): number => to.measureText(line).width;
    const lines = Math.min(words.length, Math.ceil(measure(text) / (WIDTH - SAFE.side * 2)));
    let best = [text];
    let least = Infinity;
    // Two or three lines of a few words: trying every way to break them is quicker than being clever.
    const split = (from: number, made: string[]): void => {
      if (made.length === lines - 1) {
        const all = [...made, words.slice(from).join(" ")];
        const widest = Math.max(...all.map(measure));
        if (widest < least) { least = widest; best = all; }
        return;
      }
      for (let next = from + 1; next < words.length; next++) split(next, [...made, words.slice(from, next).join(" ")]);
    };
    if (lines > 1) split(0, []);
    return best;
  }
}
