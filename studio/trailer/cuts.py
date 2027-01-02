"""What the three trailers are made of: which picture from when to when, which words, and who speaks. Times are in seconds.

The cuts sit on the beats of score.py. `cut.py` turns this into pictures, `sound.py` into sound."""
from dataclasses import dataclass, field


@dataclass
class Shot:
    at: float
    name: str
    start: float = 0.0
    """The second of the filmed shot that comes first."""
    near: tuple[float, float, float, float] | None = None
    """Only a part of the picture: how much enlarged at the start and after a second more, and the middle of the part."""


@dataclass
class Words:
    at: float
    until: float
    style: str
    english: str
    arabic: str
    fade: float = 0.25


@dataclass
class Line:
    """Something the narrator says, by the name of its recording. Its subtitle stays as long as the voice."""
    at: float
    name: str
    english: str
    arabic: str


@dataclass
class Trailer:
    length: float
    height: int
    """Of the picture within 1080 lines. Subtitles stand in the black below it where there is one."""
    shots: list[Shot]
    lines: list[Line]
    words: list[Words] = field(default_factory=list)
    hits: list[tuple[float, float]] = field(default_factory=list)
    """Moments that shake the picture, and how much."""
    fades: list[tuple[float, float, float]] = field(default_factory=list)
    """From one second to another the picture becomes this share of its light."""
    look: str = "day"


NAME = ("Sands of Dominion", "رمال السيادة")
PLAY = ("Play in your browser", "العبها في متصفحك")

STONE = Trailer(
    75, 804,
    [Shot(0, "stone-carry"), Shot(5.25, "stone-wall"), Shot(9, "stone-rise"), Shot(18, "stone-wheat"), Shot(20.25, "stone-market"), Shot(23.25, "stone-caravan"), Shot(26.25, "stone-drill"), Shot(29.25, "stone-archers"), Shot(31.5, "stone-still"), Shot(36, "stone-host"), Shot(39.75, "face-scorpion"), Shot(40.875, "face-regent"), Shot(42, "stone-battery"), Shot(45, "stone-volley"), Shot(48, "stone-breach"), Shot(51, "stone-ram"), Shot(52.5, "stone-melee"), Shot(54, "stone-sally"), Shot(56.25, "stone-crash"), Shot(57.75, "stone-wide"), Shot(60, "stone-after"), Shot(66, "stone-title")],
    [
        Line(0.9, "one1", "Every kingdom begins with a single stone.", "كل مملكة تبدأ بحجر واحد."),
        Line(9.5, "one2", "Then a well. Then a wall. Then a name that travels farther than the caravans.", "ثم بئر. ثم سور. ثم اسم يسافر أبعد من القوافل."),
        Line(18.8, "one3", "Feed them, and they will stay.", "أطعمهم، وسيبقون."),
        Line(26.7, "one4", "Protect them, and they will stand.", "احمهم، وسيصمدون."),
        Line(32.1, "one5", "But the desert remembers every wall that ever fell.", "لكن الصحراء تذكر كل سور سقط فيها."),
        Line(60.9, "one6", "So. What will you build that is worth defending?", "فماذا ستبني ويستحق أن تدافع عنه؟"),
        Line(67.4, "title", "", ""),
    ],
    [Words(66.5, 74.2, "name", *NAME, 0.9), Words(69.6, 74.2, "play", *PLAY, 0.8)],
    [(42, 1), (48, 1), (51, 0.7), (54, 0.8), (57, 0.8), (60, 0.5), (66, 0.5)],
    [(0, 1.2, 1), (59.6, 59.95, 0), (60, 61.2, 1), (74, 75, 0)],
)

FALLS = (20.5, 22, 23.5, 24.5, 25.5, 26.5, 27.5, 28.5)
SIGNALS = (0.5, 1, 1.5, 1.75, 2, 2.25, 2.375, 2.5, 2.625, 2.75)
LEFT = ("Rulers left", "حكام باقون")
MEDALS = ("bronze-3", "bronze-1", "silver-3", "silver-1", "gold-1", "emerald-1", "emir", "sultan")
THRONES = Trailer(
    46.5, 1080,
    [Shot(0, "ten-land"), Shot(4, "ten-wall"), Shot(6, "ten-town"), Shot(7.5, "ten-bag", 0.4), Shot(9, "ten-formation", 0.05), Shot(13, "ten-raid"), Shot(15, "ten-village", 0.4), Shot(17, "ten-reckoning")]
    + [Shot(at, f"ten-fall-{left}") for at, left in zip(FALLS, range(9, 1, -1))]
    + [Shot(30, "ten-armies"), Shot(32, "ten-charge-red"), Shot(33, "ten-charge-blue"), Shot(34, "ten-clash"), Shot(36, "black"), Shot(38, "ten-results", 0.1, (2.5, 0.12, 0.401, 0.34))]
    + [Shot(39.5 + 0.25 * i, f"medal-{name}") for i, name in enumerate(MEDALS)] + [Shot(42, "ten-last")],
    [
        Line(0.5, "ten1", "", ""), Line(4.15, "ten2", "", ""), Line(9.15, "ten3", "", ""), Line(13.15, "ten4", "", ""),
        Line(17.25, "ten5", "From day twelve, the weakest falls.", "من اليوم الثاني عشر يسقط الأضعف."),
        Line(40.2, "ten6", "", ""), Line(42.5, "title", "", ""),
    ],
    [Words(at, then, "count", str(i + 1), str(i + 1), 0) for i, (at, then) in enumerate(zip(SIGNALS, (*SIGNALS[1:], 4)))]
    + [Words(3.0, 4, "label", "Rulers. One land.", "حكام. أرض واحدة.", 0.1)]
    + [Words(4, 5.6, "shout", "Build", "ابنِ", 0.06), Words(9, 10.6, "shout", "Command", "قُد", 0.06), Words(13, 14.6, "shout", "Take", "انتزع", 0.06)]
    + [Words(at, then - 0.04, "count", str(left), str(left), 0) for at, then, left in zip(FALLS, (*FALLS[1:], 30), range(9, 1, -1))]
    + [Words(20.5, 30, "label", *LEFT, 0.1)]
    + [Words(40.3, 42, "under", "Be the last", "كن الأخير", 0.1)]
    + [Words(42.4, 46, "name", *NAME, 0.5), Words(43.6, 46, "play", *PLAY, 0.5)],
    [(4, 0.4), (9, 0.4), (13, 0.5), (17, 0.9)] + [(at, 0.9) for at in FALLS] + [(30, 1), (32, 0.7), (33, 0.7), (34, 1), (42, 0.7)],
    [(0, 0.5, 1), (45.7, 46.4, 0)],
)

NIGHT = Trailer(
    62, 804,
    [Shot(0, "night-fires"), Shot(6, "face-guard"), Shot(10, "night-granary"), Shot(12.4, "night-baker"), Shot(14.8, "night-medic"), Shot(17.2, "face-archer"), Shot(22, "night-commander"), Shot(28, "face-fire"), Shot(32, "night-line"), Shot(36.8, "night-hold"), Shot(39.6, "night-release", 0.4), Shot(42.2, "night-rain"), Shot(45, "night-ram"), Shot(46.6, "night-breach"), Shot(48.6, "night-melee"), Shot(50, "night-shields"), Shot(51.4, "black"), Shot(53.4, "night-dawn"), Shot(57.4, "black")],
    [
        Line(1.6, "night1", "They lit their fires at sunset.", "أوقدوا نيرانهم عند الغروب."),
        Line(10.5, "night2", "We counted the bread. We counted the arrows.", "عددنا الخبز. عددنا السهام."),
        Line(17.9, "night3", "Nobody counted the men.", "لم يعدّ أحد الرجال."),
        Line(37.7, "night4", "Hold.", "اثبتوا."),
        Line(54.7, "night5", "Still ours.", "ما زالت لنا."),
    ],
    [Words(57.4, 61.2, "name", *NAME, 0), Words(58.8, 61.2, "play", *PLAY, 0.7)],
    [(39.6, 0.6), (42.2, 0.8), (45, 0.9), (46.6, 1), (48.6, 0.8), (50, 0.9)],
    [(0, 2.0, 1), (53.4, 53.4, 0), (53.4, 54.6, 1), (57.1, 57.4, 0), (57.4, 57.4, 1), (61, 62, 0)],
    "night",
)

TRAILERS = {"stone": STONE, "thrones": THRONES, "night": NIGHT}
