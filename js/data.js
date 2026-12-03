'use strict';
/* Static reference data: foods, activity METs, meal ideas, lifting exercises. Halal only (no pork, no alcohol). */

/* F(name, aliases, kcal per 100 g, protein per 100 g, [[portion label, grams]], tags)
   The first group matches the food reference table in memory.md (Section 5). */
const F = (name, aliases, k100, p100, portions, tags = []) => ({ name, aliases, k100, p100, portions: portions.map(([label, g]) => ({ label, g, kcal: k100 * g / 100, protein: p100 * g / 100 })), tags });
const FOODS = [
  F('Egg (large)', ['eggs', 'egg', 'anday', 'anda', 'ande', 'boiled egg', 'fried egg'], 140, 12, [['1 egg', 50], ['2 eggs', 100], ['3 eggs', 150]], ['ref']),
  F('Milk, 2% (glass)', ['glass of milk', 'milk', 'doodh'], 48, 3.2, [['1 glass (250 ml)', 250], ['Half glass', 125], ['Splash', 30]], ['ref', 'dairy']),
  F('Lactose-free milk, 2%', ['lactose free milk', 'lactose-free milk', 'lactaid'], 48, 3.2, [['1 glass (250 ml)', 250], ['Half glass', 125]], ['ref']),
  F('Chapati / whole wheat roti', ['rotis', 'roti', 'chapatis', 'chapati', 'chapatti', 'phulka'], 288, 8.75, [['1 roti (medium)', 40], ['2 rotis', 80]], ['ref']),
  F('Paratha (homemade)', ['parathas', 'paratha', 'parontha'], 344, 6.25, [['1 paratha', 80]], ['ref']),
  F('Greek yogurt, plain nonfat', ['greek yogurt', 'greek yoghurt'], 59, 10, [['1 cup (170 g)', 170], ['Small pot (125 g)', 125]], ['ref', 'dairy']),
  F('Protein shake (whey in water)', ['protein shake', 'whey', 'shake', 'scoop'], 375, 75, [['1 scoop', 32], ['2 scoops', 64]], ['ref']),
  F('Chicken breast, cooked', ['chicken breast', 'grilled chicken', 'chicken'], 165, 31, [['100 g', 100], ['150 g', 150], ['1 breast (170 g)', 170]], ['ref']),
  F('White rice, cooked', ['white rice', 'rice', 'chawal'], 130, 2.6, [['1 cup', 158], ['Half cup', 79], ['1 plate', 250]], ['ref']),
  F('Banana (medium)', ['bananas', 'banana', 'kela'], 89, 0.85, [['1 medium', 118]], ['ref']),
  F('Knorr Chatt Patta Noodles', ['knorr', 'chatt patta', 'chatpatta', 'noodles'], 430, 10, [['50 g serving', 50], ['100 g', 100]], ['ref', 'exact']),
  F('Toast, whole wheat', ['toast', 'bread', 'slice of bread'], 250, 12.5, [['1 slice', 32], ['2 slices', 64]]),
  F('Omelette (2 eggs)', ['omelette', 'omelet'], 154, 11, [['1 omelette', 120]]),
  F('Daal (lentil curry)', ['daal', 'dal', 'dhal', 'lentils'], 130, 7, [['1 bowl', 250], ['Small bowl', 150]]),
  F('Chicken curry / karahi', ['karahi', 'chicken curry', 'salan', 'qorma', 'korma'], 140, 12, [['1 bowl', 250], ['Small bowl', 150]]),
  F('Chicken biryani', ['biryani', 'biriyani'], 200, 9, [['1 plate', 350], ['Small plate', 220]]),
  F('Seekh kebab', ['seekh kebab', 'kebab', 'kabab'], 250, 17, [['1 kebab', 60], ['2 kebabs', 120]]),
  F('Chapli kebab', ['chapli'], 280, 16, [['1 kebab', 100]]),
  F('Samosa', ['samosas', 'samosa'], 300, 5, [['1 samosa', 90]]),
  F('Chana (chickpea curry)', ['chana', 'chole', 'chickpeas'], 150, 6, [['1 bowl', 250]]),
  F('Naan', ['naan'], 290, 9, [['1 naan', 90], ['Half naan', 45]]),
  F('Tuna, canned in water', ['tuna'], 116, 26, [['1 can (drained)', 120], ['1 pouch (74 g)', 74]]),
  F('Salmon, cooked', ['salmon', 'fish'], 206, 22, [['1 fillet', 150]]),
  F('Beef mince, cooked (halal)', ['keema', 'mince', 'ground beef', 'qeema'], 254, 26, [['100 g', 100], ['1 bowl (150 g)', 150]]),
  F('Steak, cooked (halal)', ['steak', 'beef'], 220, 29, [['Palm-size (100 g)', 100], ['Medium (200 g)', 200]]),
  F('Oats, dry', ['oats', 'oatmeal', 'porridge'], 389, 16.9, [['40 g', 40], ['Half cup', 40]]),
  F('Yogurt (dahi), plain', ['dahi', 'yogurt', 'yoghurt', 'raita'], 61, 3.5, [['1 cup', 245], ['Small bowl', 150]], ['dairy']),
  F('Apple', ['apples', 'apple', 'saib'], 52, 0.3, [['1 medium', 182]]),
  F('Orange', ['oranges', 'orange'], 47, 0.9, [['1 medium', 131]]),
  F('Mango', ['mango', 'aam'], 60, 0.8, [['1 cup', 165], ['1 whole', 200]]),
  F('Dates', ['dates', 'khajoor', 'khajur'], 277, 1.8, [['1 date', 24], ['3 dates', 72]]),
  F('Almonds', ['almonds', 'badam', 'nuts'], 579, 21, [['Small handful', 28]]),
  F('Peanut butter', ['peanut butter'], 588, 25, [['1 tbsp', 16], ['2 tbsp', 32]]),
  F('Mixed salad (no dressing)', ['salad'], 20, 1.5, [['1 bowl', 100]]),
  F('Mixed vegetables, cooked', ['vegetables', 'veggies', 'sabzi', 'sabji'], 65, 2.5, [['1 cup', 180]]),
  F('Potato, boiled', ['potato', 'aloo'], 87, 1.9, [['1 medium', 170]]),
  F('Sweet potato, baked', ['sweet potato'], 90, 2, [['1 medium', 150]]),
  F('Hummus', ['hummus'], 166, 7.9, [['2 tbsp', 30]]),
  F('Avocado', ['avocado'], 160, 2, [['Half avocado', 100]]),
  F('Tofu, firm', ['tofu'], 144, 17, [['100 g', 100]]),
  F('Protein bar', ['protein bar'], 350, 30, [['1 bar', 60]]),
  F('Shawarma wrap (chicken)', ['shawarma', 'wrap'], 210, 12, [['1 wrap', 300]]),
  F('Burger (halal, single)', ['burger'], 250, 13, [['1 burger', 200]]),
  F('Pizza', ['pizza'], 266, 11, [['1 slice', 107], ['2 slices', 214]]),
  F('French fries', ['fries', 'chips'], 312, 3.4, [['Medium', 117], ['Large', 154]]),
  F('Pasta, cooked', ['pasta'], 158, 5.8, [['1 cup', 140], ['1 plate', 250]]),
  F('Chai with milk & sugar', ['chai', 'tea'], 50, 1.6, [['1 cup', 200]]),
  F('Coffee, black', ['coffee', 'black coffee'], 1, 0.1, [['1 cup', 240]]),
  F('Latte (2% milk)', ['latte', 'cappuccino'], 40, 2.6, [['Regular (350 ml)', 350]], ['dairy']),
  F('Soda (regular)', ['soda', 'coke', 'pepsi', 'sprite'], 42, 0, [['1 can', 330]]),
  F('Diet soda / zero sugar', ['diet coke', 'coke zero', 'pepsi max', 'diet pepsi', 'diet soda', 'zero sugar', 'diet'], 0.4, 0, [['1 can', 330]]),
  F('Orange juice', ['juice', 'orange juice'], 45, 0.7, [['1 glass', 250]]),
  F('Dark chocolate', ['dark chocolate', 'chocolate'], 598, 7.8, [['1 square', 10], ['4 squares', 40]]),
  F('Cookie / biscuit', ['cookie', 'cookies', 'biscuit', 'biscuits'], 488, 5, [['1 cookie', 15]]),
  F('Olive oil', ['olive oil', 'oil'], 884, 0, [['1 tbsp', 13.5], ['1 tsp', 4.5]]),
  F('Ghee', ['ghee'], 900, 0, [['1 tbsp', 13], ['1 tsp', 4.5]]),
  F('Butter', ['butter'], 717, 0.9, [['1 tbsp', 14], ['1 tsp', 5]], ['dairy']),
  F('Honey', ['honey'], 304, 0.3, [['1 tbsp', 21], ['1 tsp', 7]]),
  F('Sugar', ['sugar'], 387, 0, [['1 tsp', 4], ['1 tbsp', 12]]),
];

/* Compendium of Physical Activities, approximate (memory.md Section 10.2). */
const ACTIVITIES = [
  { id: 'walk_mod', name: 'Walking, moderate (3 mph)', short: 'Walk', met: 3.5, kind: 'cardio' },
  { id: 'walk_brisk', name: 'Walking, brisk (3.5 mph)', short: 'Brisk walk', met: 4.3, kind: 'cardio' },
  { id: 'incline', name: 'Incline treadmill walk', short: 'Incline walk', met: 6.0, kind: 'cardio' },
  { id: 'cycle', name: 'Cycling, stationary (moderate)', short: 'Bike', met: 6.8, kind: 'cardio' },
  { id: 'elliptical', name: 'Elliptical, moderate', short: 'Elliptical', met: 5.0, kind: 'cardio' },
  { id: 'run6', name: 'Running, 6 mph', short: 'Run', met: 9.8, kind: 'cardio' },
  { id: 'lift', name: 'Weight lifting', short: 'Lifting', met: 3.5, metHard: 6.0, kind: 'lifting' },
  // More activities the coach can log from chat (not shown as chips unless picked).
  { id: 'run', name: 'Running', short: 'Run', met: 9.8, kind: 'cardio', extra: true },
  { id: 'swim', name: 'Swimming, moderate', short: 'Swim', met: 7.0, kind: 'cardio', extra: true },
  { id: 'hiit', name: 'HIIT / circuit', short: 'HIIT', met: 8.0, kind: 'cardio', extra: true },
  { id: 'hike', name: 'Hiking', short: 'Hike', met: 6.0, kind: 'cardio', extra: true },
  { id: 'stairs', name: 'Stair climber', short: 'Stairs', met: 9.0, kind: 'cardio', extra: true },
  { id: 'row', name: 'Rowing machine, moderate', short: 'Row', met: 7.0, kind: 'cardio', extra: true },
  { id: 'yoga', name: 'Yoga / pilates', short: 'Yoga', met: 3.0, kind: 'cardio', extra: true },
  { id: 'dance', name: 'Dancing / zumba', short: 'Dance', met: 5.5, kind: 'cardio', extra: true },
  { id: 'sports', name: 'Sports (football, tennis, badminton…)', short: 'Sports', met: 7.0, kind: 'cardio', extra: true },
  { id: 'other', name: 'Other workout', short: 'Workout', met: 5.0, kind: 'cardio', extra: true },
];
/* MET for walking/running from speed (Compendium), else the activity's own value. */
function metFor(id, mph, intensity) {
  const a = ACTIVITIES.find(x => x.id === id) || ACTIVITIES.find(x => x.id === 'other');
  if (mph > 0 && /^(run|run6|walk_mod|walk_brisk)$/.test(id)) {
    const t = mph < 3 ? 3.0 : mph < 3.5 ? 3.5 : mph < 4.2 ? 4.3 : mph < 4.8 ? 6.0 : mph < 5.5 ? 8.3 : mph < 6.5 ? 9.8 : mph < 7.5 ? 11.0 : 11.8;
    return t;
  }
  if (id === 'lift') return intensity === 'vigorous' || intensity === 'hard' ? 6.0 : 3.5;
  return a.met * (intensity === 'easy' ? 0.8 : intensity === 'hard' ? 1.2 : 1);
}

const LIFTS = ['Squats', 'Bench press', 'Push-ups', 'Rows', 'Lunges', 'Shoulder press', 'Planks', 'Barbell / EZ curls', 'Incline dumbbell curls', 'Hammer curls', 'Close-grip bench', 'Dips', 'Rope pushdowns', 'Overhead tricep ext.'];

/* No-cook / low-cook, halal meal ideas. "dairy" ones get a lactose-free note. */
const MEAL_IDEAS = [
  { name: 'Protein shake (whey isolate, water)', kcal: 120, p: 24, note: 'Isolate is very low in lactose' },
  { name: '3 boiled eggs', kcal: 210, p: 18 },
  { name: 'Greek yogurt + a few berries', kcal: 150, p: 17, dairy: true },
  { name: 'Tuna pouch on 1 roti', kcal: 195, p: 19 },
  { name: 'Grilled chicken (100 g) + 1 roti + salad', kcal: 310, p: 36 },
  { name: 'Grilled chicken (150 g) + 1 cup rice + veggies', kcal: 500, p: 52 },
  { name: 'Small bowl daal + 1 roti', kcal: 310, p: 14 },
  { name: '2 eggs + 1 slice toast', kcal: 220, p: 16 },
  { name: 'Apple + 1 tbsp peanut butter', kcal: 190, p: 4 },
  { name: 'Banana', kcal: 105, p: 1 },
  { name: 'Small handful of almonds', kcal: 160, p: 6 },
  { name: 'Glass of lactose-free milk', kcal: 120, p: 8 },
];

/* The 13 smart-scale metrics (memory.md Section 3). */
const SCALE_METRICS = [
  ['weight_kg', 'Weight', 'kg', 2], ['bmi', 'BMI', '', 1], ['body_fat_pct', 'Body fat', '%', 1], ['metabolic_age', 'Metabolic age', '', 0],
  ['fat_free_kg', 'Fat-free weight', 'kg', 2], ['subcutaneous_fat_pct', 'Subcutaneous fat', '%', 1], ['visceral_fat', 'Visceral fat', '', 0],
  ['body_water_pct', 'Body water', '%', 1], ['skeletal_muscle_pct', 'Skeletal muscle', '%', 1], ['bone_mass_kg', 'Bone mass', 'kg', 2],
  ['bmr_kcal', 'BMR', 'kcal', 0], ['muscle_mass_kg', 'Muscle mass', 'kg', 2], ['protein_pct', 'Protein', '%', 1],
];
const MEASURES = [['waist_cm', 'Waist (at belly button)'], ['chest_cm', 'Chest'], ['arm_cm', 'Arm (flexed)'], ['hips_cm', 'Hips'], ['neck_cm', 'Neck'], ['thigh_cm', 'Thigh']];
