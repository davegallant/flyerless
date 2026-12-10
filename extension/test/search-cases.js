// Searches over the real product names in catalog-names.json, for search.test.js and
// scripts/search-eval.mjs. `best` must be among the best matches (it is the thing searched
// for); `rest` must not be (it only mentions it). Names are exact, as the stores print them.
// When the ranking changes, run `just search-eval` and add cases for anything it got wrong.

/** @type {{ q: string, best: string[], rest: string[] }[]} */
export const CASES = [
  {
    q: "banana",
    best: ["Frozen Strawberries and Bananas"],
    rest: [
      "Compliments Low Fat Pudding Cups Banana 4 x 99 g",
      "Gerber Organic Wheat & Wholegrain Oat Banana, Baby Cereal",
      "Chubby Soft Drink Go Bananas 250 ml (bottle)",
      "Banana Split Flavoured Ice Cream",
      "Farm Boy Banana Bites, Dark or Milk Chocolate",
    ],
  },
  {
    q: "pizza",
    best: [
      "Giuseppe Pizzeria Rising Crust Deluxe Pizza",
      "Frozen Hawaiian Pizza, Casa Di Mama",
      "Frozen Chicken, Bacon and Caramelized Onion Flatbread Pizza",
      "All Dressed Pizza",
    ],
    rest: ["00 Style Pizza Flour", "Compliments Shredded Cheese Pizza Mozzarella 320 g"],
  },
  {
    q: "coffee",
    best: [
      "Instant Coffee",
      "Breakfast Blend Ground Coffee",
      "French Roast Whole Bean Coffee",
      "Hazelnut Flavoured Instant Coffee, Rich",
      "Canadian Maple Flavoured Ground Coffee",
    ],
    rest: ["Lactose Free Hazelnut Coffee Whitener, Coffee-mate", "After Eight Flavoured Coffee Whitener, Coffee Mate"],
  },
  {
    q: "apples",
    best: ["Bag of Apples, Ambrosia", "Honeycrisp Apples", "Apples, Cortland", "Gala Apples, 4 lb bag"],
    rest: ["100% Pure Apple Juice", "Gerber Multigrain Apples & Oranges Baby Cereal", "Apple Pie Filling"],
  },
  {
    q: "peanut butter",
    best: ["Crunchy Peanut Butter", "Extra Creamy Peanut Butter", "Extra Roasted Flavour Peanut Butter"],
    rest: ["Dark Chocolate Peanut Butter Cups", "Dipps Granola Bars – Peanut Butter"],
  },
  {
    q: "eggs",
    best: ["Large Eggs", "Premium Large Eggs"],
    rest: ["Broad Egg Noodles", "Chips Ahoy! Cadbury Mini Eggs Cookies"],
  },
  {
    q: "chicken",
    best: ["Extra Lean Ground Chicken", "Jerk Chicken"],
    rest: ["Chicken Broth", "Chicken Jerky Dog Treats", "Boneless Skinless Chicken Breast Fillets, Prime"],
  },
  {
    q: "chicken breast",
    best: [],
    rest: ["Buttermilk Chicken Breast Pieces"],
  },
  {
    q: "milk",
    best: ["1% Lactose-Free Milk", "1% Chocolate Milk", "2% Evaporated Milk", "Canned Coconut Milk"],
    rest: ["Alpine Milk Chocolate", "Aero Milk Chocolate Bar"],
  },
  {
    q: "yogurt",
    best: ["0% Plain Greek Yogurt", "2% Strawberry Greek Yogurt"],
    rest: [],
  },
  {
    q: "strawberries",
    best: ["Frozen Sliced Strawberries"],
    rest: ["2% Strawberry Greek Yogurt", "Frozen Strawberry Yogurt"],
  },
  {
    q: "bread",
    best: ["Brioche Sliced Bread", "Artisan 12 Grain Sliced Bread, Sourdough"],
    rest: ["Breaded Butterflied Shrimp"],
  },
  {
    q: "cheese",
    best: ["Aged Cheddar Cheese", "Extra Old Cheddar Cheese"],
    rest: ["Compliments Shredded Cheese Pizza Blend 320 g"],
  },
  {
    q: "tomatoes",
    best: ["Cherry Tomatoes on the Vine, Flavor Bombs"],
    rest: [],
  },
  {
    q: "potatoes",
    best: [],
    rest: ["All Day Breakfast Steak 'N Eggs with Roasted Potatoes"],
  },
  {
    q: "oranges",
    best: ["Blood or Cara Cara Oranges", "Compliments Oranges 1.36 kg"],
    rest: ["Gerber Multigrain Apples & Oranges Baby Cereal"],
  },
  {
    q: "orange juice",
    best: ["100% Pure Orange Juice with Pulp"],
    rest: [],
  },
  {
    q: "shrimp",
    best: ["Cooked Shrimp", "Breaded Butterflied Shrimp", "Breaded Coconut Shrimp"],
    rest: ["Black Tiger Shrimp Ring", "Frozen Large Pacific White Shrimp Ring with Cocktail Sauce"],
  },
  {
    q: "onions",
    best: ["Organic Sweet Onions, Honey Sweet"],
    rest: ["Onion Rings", "Italian Sausage,Peppers and Onions Pasta Sauce"],
  },
  {
    q: "pasta sauce",
    best: ["Alfredo Pasta Sauce", "Alfredo & Roasted Garlic Pasta Sauce"],
    rest: [],
  },
  {
    q: "ground beef",
    best: ["Ground Beef Lean", "Extra Lean Ground Beef, Grass Fed"],
    rest: [],
  },
  {
    q: "lettuce",
    best: ["Butter Lettuce", "Green Leaf Lettuce"],
    rest: [],
  },
  {
    q: "butter",
    best: [],
    rest: ["Almond Scented Strenghening Shampoo with Shea Butter", "Butter Lettuce"],
  },
  {
    q: "paper towel",
    best: ["2-Ply Paper Towels", "2-Ply Paper Towel, Ultra"],
    rest: [],
  },
];

// Known misses: wrong today, printed by search-eval.mjs but not asserted. Fix one, then move it
// into CASES.
/** @type {{ q: string, name: string, want: "best" | "rest", why: string }[]} */
export const KNOWN_MISSES = [
  { q: "banana", name: "MadeGood Organic Granola Minis Chocolate Banana 5 x 24 g", want: "rest",
    why: "no word in the name is clearly more of a product than banana (granola and minis rarely end names)" },
  { q: "oranges", name: "Mandarin Oranges, 2 lb bag", want: "best", why: "mandarin ends names (Mandarins) more than twice as often as orange" },
  { q: "chicken breast", name: "Boneless Skinless Chicken Breast Fillets, Prime", want: "best",
    why: "the head noun is fillets: a cut named after the search words isn't recognised" },
  { q: "chicken", name: "Butter Chicken", want: "best",
    why: "butter (0.25, from peanut butter) outranks chicken (0.14, often a modifier: chicken broth)" },
  { q: "chicken", name: "Smoky Jerk Chicken on Rice with Pineapple Frozen Meal", want: "rest",
    why: "cutting at \"on\" drops the real head, Frozen Meal" },
  { q: "milk", name: "Low-Fat Sweetened Condensed Milk", want: "best", why: "condensed (as in soup) outranks milk" },
];
