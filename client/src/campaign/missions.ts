import { BUILDINGS, DIFFICULTIES, GOODS, PERSONALITIES, type BuildingKey, type GoodKey, type PersonalityKey } from "../generated/data";
import { Command, Controller, MapKind, OBJECTIVES, Relation } from "../generated/interface";
import type { Start } from "../simulation/protocol";

type Text = Record<"en" | "ar", string>;

/** A mission is data: a match configuration, edit commands, and text. The engine knows nothing of campaigns. */
export interface Mission {
  id: string;
  title: Text;
  briefing: Text;
  speaker?: PersonalityKey;
  requires?: readonly string[];
  map: number;
  start: Start;
  /** One text for each objective, in the engine's order. */
  goals: readonly Text[];
}

/** Operations of the `edit` command. */
export const Edit = { tile: 0, building: 1, units: 2, stock: 3, objective: 4, play: 5, erase: 6, relation: 7 } as const;

type Difficulty = (typeof DIFFICULTIES)[number];
interface Rival { lord: PersonalityKey; difficulty: Difficulty; peace?: boolean }
type Goal = { text: Text } & (
  | { kind: "defeat_rivals" }
  | { kind: "stock_good"; good: GoodKey; amount: number }
  | { kind: "reach_population" | "reach_happiness" | "survive_until_day"; amount: number }
  | { kind: "own_buildings"; building: BuildingKey; amount: number }
);
interface Plan {
  id: string; speaker?: PersonalityKey; title: Text; briefing: Text;
  map: number; size: number; seed: number; goods?: number;
  /** Rivals stand together against the player, unless they feud. */
  rivals?: readonly Rival[];
  feud?: boolean;
  goals: readonly Goal[];
}

const MODE_EDIT = 1;
const HUMAN_TEAM = 0;
const RIVAL_TEAM = 1;

function mission(plan: Plan, before: string | undefined): Mission {
  const rivals = plan.rivals ?? [];
  const edit = (op: number, a = 0, b = 0, c = 0): number[] => [Command.edit, op, a, b, c, 0];
  const subject = (goal: Goal): number => (goal.kind === "stock_good" ? GOODS.findIndex((good) => good.key === goal.good) : goal.kind === "own_buildings" ? BUILDINGS.findIndex((building) => building.key === goal.building) : 0);
  return {
    id: plan.id, title: plan.title, briefing: plan.briefing, map: plan.map, goals: plan.goals.map((goal) => goal.text),
    ...(plan.speaker ? { speaker: plan.speaker } : {}), ...(before ? { requires: [before] } : {}),
    start: {
      config: [
        plan.size, plan.seed, 0, plan.map, rivals.length + 1, plan.goods ?? 100, 0, MODE_EDIT,
        Controller.human, HUMAN_TEAM, 0, DIFFICULTIES.indexOf("normal"),
        ...rivals.flatMap((rival, i) => [Controller.computer, plan.feud ? RIVAL_TEAM + i : RIVAL_TEAM, PERSONALITIES.indexOf(rival.lord), DIFFICULTIES.indexOf(rival.difficulty)]),
      ],
      setup: [
        ...rivals.flatMap((rival, i) => (rival.peace ? [edit(Edit.relation, 0, i + 1, Relation.peace)] : [])),
        ...plan.goals.map((goal) => edit(Edit.objective, OBJECTIVES.indexOf(goal.kind), subject(goal), goal.kind === "defeat_rivals" ? 0 : goal.amount)),
        edit(Edit.play),
      ],
    },
  };
}

const PLANS: readonly Plan[] = [
  {
    id: "dry-well", speaker: "architect", map: MapKind.oasis, size: 96, seed: 31,
    title: { en: "The Dry Well", ar: "البئر الجافة" },
    briefing: {
      en: "The caravans no longer stop here. The old well is dust, and the last families sleep under torn canvas.\nRaise houses, dig for water and keep the people content. A realm begins with a full cup.",
      ar: "لم تعد القوافل تتوقف هنا. صارت البئر القديمة غبارًا، وآخر العائلات تنام تحت خيام ممزقة.\nشيّد البيوت واحفر بحثًا عن الماء وأرضِ الناس. كل مملكة تبدأ بكأس ممتلئة.",
    },
    goals: [
      { kind: "own_buildings", building: "well", amount: 2, text: { en: "Dig two wells", ar: "احفر بئرين" } },
      { kind: "reach_population", amount: 30, text: { en: "Shelter 30 people", ar: "آوِ 30 شخصًا" } },
      { kind: "reach_happiness", amount: 65, text: { en: "Raise happiness to 65", ar: "ارفع السعادة إلى 65" } },
    ],
  },
  {
    id: "bread", speaker: "merchant", map: MapKind.plains, size: 128, seed: 77,
    title: { en: "Bread for the Road", ar: "خبز للطريق" },
    briefing: {
      en: "Word of your wells has spread, and now the caravans ask for bread. Wheat wants green ground, the mill wants wheat, and the ovens want flour.\nFill the granary and every trader between here and the sea will know your name.",
      ar: "انتشر خبر آبارك، والآن تسأل القوافل عن الخبز. القمح يحتاج أرضًا خضراء، والطاحونة تحتاج القمح، والأفران تحتاج الدقيق.\nاملأ مخزن الحبوب وسيعرف اسمك كل تاجر من هنا إلى البحر.",
    },
    goals: [
      { kind: "own_buildings", building: "wheat_farm", amount: 3, text: { en: "Work three wheat farms", ar: "شغّل ثلاث مزارع قمح" } },
      { kind: "own_buildings", building: "bakery", amount: 2, text: { en: "Run two bakeries", ar: "شغّل مخبزين" } },
      { kind: "stock_good", good: "bread", amount: 150, text: { en: "Store 150 bread", ar: "خزّن 150 رغيفًا" } },
    ],
  },
  {
    id: "stone", speaker: "architect", map: MapKind.riverValley, size: 128, seed: 5, goods: 150,
    title: { en: "Stone and Mortar", ar: "الحجر والملاط" },
    briefing: {
      en: "Full granaries draw eyes. Riders were seen on the far ridge at dusk, counting our roofs.\nBefore they return, I want walls of sandstone, a proper gate, and towers that see past the river.",
      ar: "المخازن الممتلئة تجذب العيون. شوهد فرسان على التل البعيد عند الغروب يعدّون أسقفنا.\nقبل أن يعودوا أريد أسوارًا من الحجر الرملي وبوابة متينة وأبراجًا ترى ما وراء النهر.",
    },
    goals: [
      { kind: "own_buildings", building: "gatehouse", amount: 1, text: { en: "Build a gatehouse", ar: "ابنِ بوابة محصنة" } },
      { kind: "own_buildings", building: "sandstone_wall", amount: 40, text: { en: "Raise 40 sections of sandstone wall", ar: "شيّد 40 قطعة من السور الحجري" } },
      { kind: "own_buildings", building: "round_tower", amount: 2, text: { en: "Build two round towers", ar: "ابنِ برجين مستديرين" } },
    ],
  },
  {
    id: "raiders", speaker: "scorpion", map: MapKind.desert, size: 128, seed: 19, rivals: [{ lord: "scorpion", difficulty: "normal" }],
    title: { en: "Night Raiders", ar: "غزاة الليل" },
    briefing: {
      en: "You built a fine little nest, stranger. My riders will take what they please, when they please.\nLet us see whether you still stand in twelve days.",
      ar: "بنيت عشًا جميلًا أيها الغريب. سيأخذ فرساني ما يشاؤون متى يشاؤون.\nلنرَ إن كنت ستبقى واقفًا بعد اثني عشر يومًا.",
    },
    goals: [{ kind: "survive_until_day", amount: 12, text: { en: "Keep your castle until day 12", ar: "احتفظ بقلعتك حتى اليوم 12" } }],
  },
  {
    id: "pass", speaker: "falcon", map: MapKind.mountainPass, size: 128, seed: 42, goods: 150, rivals: [{ lord: "falcon", difficulty: "easy" }],
    title: { en: "The Falcon's Pass", ar: "ممر الصقر" },
    briefing: {
      en: "Every road through these mountains is mine, and every cart pays me for the privilege.\nCome and take the pass, if your soldiers can climb as well as they can hide.",
      ar: "كل طريق في هذه الجبال لي، وكل عربة تدفع لي مقابل المرور.\nتعال وخذ الممر إن كان جنودك يجيدون الصعود كما يجيدون الاختباء.",
    },
    goals: [{ kind: "defeat_rivals", text: { en: "Destroy the Falcon's keep", ar: "دمّر حصن الصقر" } }],
  },
  {
    id: "bargain", speaker: "merchant", map: MapKind.coast, size: 128, seed: 63, rivals: [{ lord: "merchant", difficulty: "normal", peace: true }, { lord: "scorpion", difficulty: "normal" }],
    title: { en: "The Merchant's Bargain", ar: "صفقة التاجر" },
    briefing: {
      en: "War is bad for prices, friend. Keep your hands off my caravans and I keep my purse open.\nShow me a coffer with two and a half thousand gold and two trading posts, and the harbour is yours. The Scorpion, sadly, signed nothing.",
      ar: "الحرب سيئة للأسعار يا صديقي. ابتعد عن قوافلي وسأبقي محفظتي مفتوحة.\nأرني خزينة فيها ألفان وخمسمئة قطعة ذهب ومركزين للتجارة، والميناء لك. أما العقرب فلم يوقّع شيئًا.",
    },
    goals: [
      { kind: "own_buildings", building: "trading_post", amount: 2, text: { en: "Build two trading posts", ar: "ابنِ مركزين للتجارة" } },
      { kind: "stock_good", good: "gold", amount: 2500, text: { en: "Hold 2,500 gold", ar: "اجمع 2500 قطعة ذهب" } },
    ],
  },
  {
    id: "gate", speaker: "iron_regent", map: MapKind.showcase, size: 128, seed: 11, rivals: [{ lord: "iron_regent", difficulty: "hard" }, { lord: "falcon", difficulty: "hard" }],
    title: { en: "Hold the Gate", ar: "احمِ البوابة" },
    briefing: {
      en: "Two banners have joined under mine. Your walls are handsome. I have brought engines for them.\nOpen the gate and your people may keep their roofs. Close it, and count the days.",
      ar: "انضمت رايتان تحت رايتي. أسوارك جميلة، وقد أحضرت لها آلات الحصار.\nافتح البوابة ويحتفظ أهلك بأسقفهم. أغلقها وعُدّ الأيام.",
    },
    goals: [
      { kind: "survive_until_day", amount: 18, text: { en: "Hold the castle until day 18", ar: "احمِ القلعة حتى اليوم 18" } },
      { kind: "reach_population", amount: 40, text: { en: "Keep 40 people in the castle", ar: "أبقِ 40 شخصًا في القلعة" } },
    ],
  },
  {
    id: "throne", speaker: "sand_queen", map: MapKind.riverValley, size: 192, seed: 88, goods: 200, feud: true, rivals: [{ lord: "iron_regent", difficulty: "normal" }, { lord: "sand_queen", difficulty: "hard" }, { lord: "falcon", difficulty: "normal" }],
    title: { en: "The Last Throne", ar: "العرش الأخير" },
    briefing: {
      en: "Three thrones and one river. You have come a long way from a dry well.\nThe desert keeps only one name. Let us find out whose.",
      ar: "ثلاثة عروش ونهر واحد. لقد قطعت طريقًا طويلًا منذ البئر الجافة.\nالصحراء لا تحفظ إلا اسمًا واحدًا. فلنعرف لمن سيكون.",
    },
    goals: [{ kind: "defeat_rivals", text: { en: "Destroy every rival keep", ar: "دمّر كل حصون الخصوم" } }],
  },
];

export const MISSIONS: readonly Mission[] = PLANS.map((plan, i) => mission(plan, PLANS[i - 1]?.id));
