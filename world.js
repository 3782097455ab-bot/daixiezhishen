// One time point = two in-game hours. Numeric reserves use integer tenths.
export const DAY = 12;
export const VERSION = '0.6.0';
export const startPlace = 'shore';
export const limits = { hp: 1000, food: 1000, water: 1000, debt: 1000, L: 120, M: 120, F: 100, R: 40 };
export const policies = {
  sugar: { label: '优先糖', percent: 0, note: '保留脂肪备夜间和长途。' },
  auto: { label: '自动', percent: 45, note: '在两库之间分担常态负荷。' },
  fat: { label: '优先脂肪', percent: 100, note: '保存肌糖原以应付奔跑。' },
};
export const meals = {
  balanced: { label: '均衡入库', stores: ['L', 'M'], split: true, fat: true },
  liver: { label: '肝糖原优先', stores: ['L', 'M'], fat: true },
  muscle: { label: '肌糖原优先', stores: ['M', 'L'], fat: true },
  reserve: { label: '糖存余量转脂', stores: ['L', 'M'], reserve: 50, fat: true },
};
export const items = {
  water: { label: '饮水', water: 260 },
  ration: { label: '口粮', food: 260, carbs: 65, fat: 20 },
  fruit: { label: '野果', food: 190, carbs: 48, fat: 5 },
  shellfish: { label: '贝肉', food: 270, carbs: 25, fat: 31 },
  fish: { label: '溪鱼', food: 240, carbs: 34, fat: 26 },
  meat: { label: '兔肉', food: 350, carbs: 0, fat: 44 },
  eggs: { label: '鸟蛋', food: 170, carbs: 0, fat: 23 },
  scrap: { label: '浮材' },
  battery: { label: '蓄电池' },
  rope: { label: '麻绳' },
};
export const regions = {
  coast: { name: '漂流海岸', temp: 26, rain: 23, storm: 8 },
  forest: { name: '潮湿林地', temp: 26, rain: 30, storm: 5 },
  hill: { name: '风蚀高地', temp: 23, rain: 25, storm: 9 },
  harbor: { name: '废弃内港', temp: 25, rain: 22, storm: 5 },
};
export const sites = {
  shore: { name: '残骸滩', region: 'coast', mood: '铁锈与盐雾', text: '搁浅的行李在风中拍打船板，背后的沙脊挡住了一部分浪。', x: 11, y: 66, bed: 95, safety: true },
  cove: { name: '潮礁湾', region: 'coast', mood: '潮汐与玄武岩', text: '退潮后，礁石之间露出积水的小坑。涨潮会切断沿海一侧的近路。', x: 24, y: 85, danger: true },
  spring: { name: '林间泉', region: 'forest', mood: '溪流与岩檐', text: '树干上有两道水痕。沿溪找到浅滩，就能抄近路去栈桥。', x: 28, y: 45, danger: true, driftwood: true, bed: 70 },
  orchard: { name: '果径', region: 'forest', mood: '苔木与藤果', text: '藤蔓遮住了小道，低处的新藤先结果。这里的果实会重新长出来。', x: 22, y: 22, danger: true },
  bridge: { name: '冲沟栈桥', region: 'forest', mood: '雨沟与木栈', text: '旧栈桥剩半段，树林里还有一条绕行的踏实土路。', x: 46, y: 37, danger: true },
  station: { name: '观测站', region: 'hill', mood: '风压与记录纸', text: '木柜里留着航船联络记录。岭上阵风吹动测风杆。', x: 61, y: 15, bed: 65 },
  cape: { name: '信号岬', region: 'hill', mood: '白塔与海上杂讯', text: '架好信号设备后，可在日间观察来船并发呼救信号。', x: 86, y: 15, danger: true },
  hut: { name: '旧廊屋', region: 'harbor', mood: '砖墙与走廊', text: '屋檐接住了雨水，修好门厅后可以在这里过夜并留下检查点。', x: 60, y: 57, bed: 90, safety: true },
  shed: { name: '维修棚', region: 'harbor', mood: '机油与旧木梁', text: '有绳具，也有曾经用来修船的材料。', x: 79, y: 40, bed: 67 },
  dock: { name: '内港码头', region: 'harbor', mood: '栈板与潮表', text: '湾口水势和离岸给养都合适时，木筏能顺着出口往外走。', x: 86, y: 77, danger: true },
};
// Normal routes are always available. Shortcuts retain their local prerequisites.
export const roads = [
  ['shore', 'spring', 1, 15], ['shore', 'cove', 1, 15],
  ['spring', 'orchard', 1, 15], ['orchard', 'bridge', 1, 15],
  ['spring', 'hut', 2, 30], ['bridge', 'hut', 1, 15],
  ['bridge', 'station', 2, 30], ['station', 'cape', 1, 15],
  ['hut', 'shed', 1, 15], ['shed', 'dock', 1, 15],
  ['spring', 'bridge', 1, 10, '浅滩快穿', 'ford', 20, 20],
  ['cove', 'dock', 1, 15, '沿潮线穿过湾口', 'tide'],
];
export const gates = {
  ford: { kind: 'waterLevel', site: 'spring', unlock: 'spring', blocked: '当前溪水上涨' },
  lowWater: { kind: 'waterLevel', site: 'spring', blocked: '本时段或上一时段有暴雨' },
  tide: { kind: 'tide', unlock: 'cove', period: 6, phases: [1, 2], blocked: '低潮时开放，可在 02、04、14 或 16 时出发' },
  signalWindow: { kind: 'daylight', hours: [8, 16], blocked: '08:00–16:00 且无暴雨' },
};
// Each interval restores one unit. All durations use the same two-hour clock.
export const stocks = {
  shoreScrap: { cap: 2, interval: 12, site: 'shore', item: 'scrap', label: '搜寻漂流木' },
  coveFood: { cap: 3, interval: 6, site: 'cove', item: 'shellfish', label: '撬取岩牡蛎' },
  springWater: { cap: 3, interval: 4, site: 'spring', item: 'water', label: '取溪水' },
  springFish: { cap: 2, interval: 9, site: 'spring', item: 'fish', label: '浅滩捕鱼', demand: 7, fast: 4 },
  springScrap: { cap: 2, interval: 12, site: 'spring', item: 'scrap', label: '打捞浮材' },
  orchardFruit: { cap: 3, interval: 6, site: 'orchard', item: 'fruit', label: '摘取野果' },
  bridgeHunt: { cap: 2, interval: 18, site: 'bridge', item: 'meat', label: '追猎野兔', duration: 2, demand: 14, fast: 12, burst: 8 },
  stationWater: { cap: 2, interval: 12, site: 'station', item: 'water', label: '取集雾器储水' },
  capeEggs: { cap: 1, interval: 24, site: 'cape', item: 'eggs', label: '攀岩拾蛋', demand: 10, fast: 5, burst: 4 },
  hutWater: { cap: 2, interval: 6, site: 'hut', item: 'water', label: '收集檐下净水' },
  shedScrap: { cap: 2, interval: 12, site: 'shed', item: 'scrap', label: '拆取旧板材', demand: 8 },
  dockFood: { cap: 2, interval: 12, site: 'dock', item: 'shellfish', label: '浅湾拾贝' },
  dockWater: { cap: 2, interval: 12, site: 'dock', item: 'water', label: '收集码头檐水' },
};
export const tasks = [
  { id: 'waterline', site: 'spring', label: '看水线', duration: 0, description: '读出水位痕迹，识别水源与浅滩。' },
  { id: 'pathpost', site: 'spring', label: '辨认路桩', duration: 0, description: '抄下溪边通往旧路的标记。' },
  { id: 'shallows', site: 'spring', label: '检查浅滩', duration: 1, demand: 5, needs: ['waterline'], gate: 'lowWater', description: '确认近路，跨越时仍要看水位与供能。' },
  { id: 'waterSource', site: 'spring', label: '核实水源', duration: 1, demand: 5, needs: ['waterline'], description: '在手记标出水源。取水可另行安排。' },
  { id: 'overhang', site: 'spring', label: '查看岩檐', duration: 0, description: '看见可以改成庇护点的岩檐。' },
  { id: 'clearShelter', site: 'spring', label: '清理岩檐', duration: 2, demand: 10, needs: ['overhang'], description: '清掉碎石，探索完成后可在岩檐下过夜。' },
  { id: 'debris', site: 'spring', label: '检查漂积物', duration: 1, demand: 5, description: '查看洪水留下的旧物与手记线索。' },
  { id: 'loop', site: 'spring', label: '记录溪岸回路', duration: 0, needs: ['pathpost', 'shallows'], description: '把已确认的岔路写入手记。' },
  { id: 'wreck', site: 'shore', label: '翻查救生箱', duration: 1, demand: 6, grants: { battery: 1, scrap: 1 }, description: '可见一块蓄电池和浮材。' },
  { id: 'shoreLine', site: 'shore', label: '查看搁浅线', duration: 0, description: '木屑和断缆在沙脊后堆成一线，涨潮时这里会留下新木料。' },
  { id: 'reef', site: 'cove', label: '辨认潮沟', duration: 0, description: '海水落下时，牡蛎床旁有一条能直达内港的窄路。' },
  { id: 'wreckFloat', site: 'cove', label: '拖回搁浅浮木', duration: 2, demand: 14, grants: { scrap: 2 }, description: '这些木料可以用于木筏。' },
  { id: 'fruitTrail', site: 'orchard', label: '寻找落果', duration: 0, description: '树下的泥地里有新鲜果核。远处还有一片没被风吹倒的果树。' },
  { id: 'vines', site: 'orchard', label: '清开藤蔓', duration: 1, demand: 7, needs: ['fruitTrail'], description: '清出一条通向内侧果树的小路。' },
  { id: 'tracks', site: 'bridge', label: '辨认兽迹', duration: 0, description: '野兔的脚印从断桥旁延伸到灌丛。' },
  { id: 'blind', site: 'bridge', label: '搭设隐蔽处', duration: 1, demand: 8, needs: ['tracks'], description: '借桥墩遮挡身形。追猎还需要肌糖原和磷酸肌酸。' },
  { id: 'fog', site: 'station', label: '检查集雾器', duration: 0, description: '沿锈管找到储水罐，雾气凝成的水正在流入罐底。' },
  { id: 'callsign', site: 'station', label: '辨读航船联络记录', duration: 2, demand: 10, description: '得到求救联络呼号与日间使用说明。' },
  { id: 'nests', site: 'cape', label: '察看崖巢', duration: 0, description: '塔下的石缝里留着鸟巢，海风很大。' },
  { id: 'relay', site: 'cape', label: '排查断线', duration: 1, demand: 7, description: '检查旧天线的接线盒，确认可以接入蓄电池。' },
  { id: 'drain', site: 'hut', label: '查看引水槽', duration: 0, description: '屋后有一条通往储水桶的引水槽。' },
  { id: 'door', site: 'hut', label: '加固门厅', duration: 1, demand: 6, description: '堵住破损的门窗。探索完成后可在此留下检查点。' },
  { id: 'shop', site: 'shed', label: '检查工作台', duration: 0, description: '扳手和撬棍还在，可以拆下旧木板。' },
  { id: 'pier', site: 'dock', label: '排查浮桥', duration: 1, demand: 7, description: '拖开堵在下水口的废网，露出通往浅湾的斜坡。' },
  { id: 'rope', site: 'shed', label: '取维修绳具', duration: 1, demand: 6, grants: { rope: 1 }, description: '为木筏取得一卷可用绳具。' },
  { id: 'tideLog', site: 'dock', label: '读码头潮表', duration: 0, description: '记录剩余低潮窗口。' },
];
export const projects = [
  { id: 'antenna', site: 'cape', label: '架设天线', duration: 2, demand: 16, needs: ['callsign'], costs: { battery: 1, scrap: 1 }, checkpoint: true, description: '装好电池与支架，备妥求救设备。' },
  { id: 'signal', site: 'cape', label: '呼叫过路船只', duration: 2, demand: 12, needs: ['antenna'], gate: 'signalWindow', ending: '海上应答', description: '日间且无暴雨时发信号，发出后需要守候应答。' },
  { id: 'raft', site: 'dock', label: '扎制木筏', duration: 4, demand: 28, needs: ['tideLog'], costs: { rope: 1, scrap: 3 }, checkpoint: true, description: '三份浮材和一卷绳具。备好木筏再择潮出发。' },
  { id: 'launch', site: 'dock', label: '顺潮离岛', duration: 2, demand: 18, needs: ['raft'], gate: 'tide', voyage: true, ending: '顺潮出海', description: '低潮启程，带上至少两份食物和两份水。' },
];
export const exitRoutes = [
  { site: 'cape', steps: [['callsign', '呼号'], ['antenna', '天线']] },
  { site: 'dock', steps: [['tideLog', '潮表'], ['raft', '木筏']] },
];
