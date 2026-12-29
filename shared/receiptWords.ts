/**
 * What is known beforehand about the words on US grocery receipts. The household's own item names
 * are the dictionary that lines are matched to; these lists say what else a word could be.
 * Words are in the singular, as `singular` in receiptNames.ts leaves them.
 */

const list = (text: string) => text.trim().split(/\s+/)
const table = (rows: Record<string, string>, by = /\s+/) =>
  new Map(Object.entries(rows).map(([key, text]) => [key, text.trim().split(by)]))

/**
 * Short forms that cannot be worked out from the letters, or that could be several words of which
 * one is meant nearly always. Of more than one full form, the first is the usual.
 */
const SHORT_FOR: Record<string, string> = {
  apple: 'apl appl', avocado: 'avcdo avcd avoc avo avacado', banana: 'bnna bnnas banan bnn', beef: 'bf', blueberry: 'blubry blueb blbry',
  boneless: 'bnls bnlss', bread: 'brd', breast: 'brst bst', broccoli: 'broc brocc brocoli', butter: 'btr butr', carrot: 'crt carr',
  cheese: 'chs chz chse', chicken: 'chkn chk chckn chic ckn chik chix', chocolate: 'choc chocl chc', cleaner: 'clnr clner', coffee: 'coff cof',
  cracker: 'crkr crkrs', cream: 'crm', cucumber: 'cuc cuke cucum', detergent: 'det deterg detrgnt', frozen: 'frz frzn', green: 'grn',
  ground: 'grnd grd', juice: 'jce juc jc', large: 'lg lrg lge', laundry: 'lndry laund', lemon: 'lmn lem', lettuce: 'lett ltc letuce',
  milk: 'mlk', onion: 'onn onin', 'orange juice': 'oj', orange: 'orng orge', organic: 'org og orgnc organ', paper: 'ppr papr',
  'peanut butter': 'pb', peanut: 'pnt pnut', potato: 'pot pota potat', sauce: 'sce', small: 'sm sml', medium: 'med md',
  skinless: 'sknls sknlss', spinach: 'spin spnch', strawberry: 'strwbry strawb strwb', surface: 'srf surf', thigh: 'thgh thghs',
  tissue: 'tiss tissu', toilet: 'toil', tomato: 'tom toms tomat', towel: 'twl twls towl', trash: 'trsh', bag: 'bg bgs', water: 'wtr',
  white: 'wht', whole: 'whl', wheat: 'wht', yellow: 'ylw yel', yogurt: 'ygt yog ygrt yoghurt yogrt', pasta: 'psta',
  cereal: 'crl', sweet: 'swt', fresh: 'frsh', sliced: 'slcd sld', shredded: 'shrd shred', free: 'fr',
  original: 'org orig', chuck: 'chk', 'toilet paper': 'tp', 'olive oil': 'evoo', 'apple cider vinegar': 'acv',
  barbecue: 'bbq barbeque', macaroni: 'mac', vegetable: 'veg vgt', veggie: 'veg', mayonnaise: 'mayo', refrigerated: 'refrig',
  extra: 'xtra xt', virgin: 'vrgn', 'extra virgin': 'ev xv', steak: 'stk', stock: 'stk', stick: 'stk',
  'low fat': 'lf', 'fat free': 'ff nf', 'less sodium': 'ls', 'reduced fat': 'rf', 'gluten free': 'gf', package: 'pkg pkgd', bunch: 'bnch bch',
  salt: 'slt', salted: 'slt sltd', unsalted: 'unslt unsltd', black: 'blk', brown: 'brn', red: 'rd', mozzarella: 'mozz mozza', parmesan: 'parm', parmigiano: 'parm', chunk: 'chnk', sparkling: 'sprkl spark', 'all purpose': 'ap',
  zucchini: 'zuke zuc', family: 'fam', seedless: 'sdls sdlss', pepper: 'pepr', sausage: 'saus ssg', salad: 'sld', shampoo: 'shmp',
  sandwich: 'sand sndwch', flour: 'flr', sugar: 'sgr sug', half: 'hf hlf', grape: 'grp', bacon: 'bcn', 'peanut butter jelly': 'pbj', food: 'fd', dish: 'dsh',
  'heavy whipping cream': 'hwc', 'ice cream': 'icecream', ribeye: 'rbye', seltzer: 'seltz', roast: 'rst', pork: 'prk',
  turkey: 'trky tky', vanilla: 'van vnl', cinnamon: 'cinn', garlic: 'grlc', mushroom: 'mush shroom',
  italian: 'ital itl', french: 'fr frnch', skim: 'skm', soup: 'sp', soap: 'sp', bean: 'bn', bun: 'bn', crushed: 'crshd', diced: 'dcd', thin: 'thn', ham: 'hm',
}

/** Short form -> what it stands for; a space in one means it stands for several words. */
export const KNOWN = new Map<string, string[]>()
for (const [full, shorts] of Object.entries(SHORT_FOR)) {
  for (const short of list(shorts)) KNOWN.set(short, [...(KNOWN.get(short) ?? []), full])
}

/** Whole words of the shelves. One of these on a receipt is that thing, and short for nothing. */
export const WHOLE_WORDS = list(`
  apple apricot artichoke arugula asparagus avocado banana basil bean beet berry blackberry blueberry bok broccoli brussel cabbage
  cactus cantaloupe carrot cauliflower celery chard cherry chestnut chive cilantro clementine coconut collard corn cranberry cucumber
  currant date dill edamame eggplant endive fennel fig fruit garlic ginger grape grapefruit green guava honeydew horseradish jalapeno
  jicama kale kiwi leek lemon lentil lettuce lime lychee mandarin mango melon mint mushroom nectarine okra olive onion orange oregano
  papaya parsley parsnip pea peach pear pepper pepperoni persimmon pineapple plantain plum pomegranate potato pumpkin radish raisin
  raspberry rhubarb romaine rosemary rutabaga sage scallion shallot spinach sprout squash strawberry straw tangelo tangerine thyme
  tomatillo tomato turnip vegetable veggie watercress watermelon yam zucchini butternut acorn spaghetti honeycrisp gala fuji russet
  milk butter buttermilk cream creamer cheese cheddar mozzarella parmesan parmigiano reggiano provolone swiss gouda brie feta ricotta
  cottage colby jack monterey havarti muenster american pepperjack yogurt kefir egg margarine custard half whip whipped whipping
  almond cashew hazelnut macadamia nut peanut pecan pistachio walnut oat soy rice hemp flax chia sesame sunflower seed
  beef chicken turkey pork ham lamb veal duck fish salmon tuna cod tilapia shrimp crab lobster clam oyster scallop mussel catfish
  trout halibut sardine anchovy perch bacon sausage salami bologna pastrami prosciutto chorizo bratwurst brat kielbasa frank hot dog
  steak roast rib ribeye sirloin brisket tenderloin loin chuck breast thigh drumstick leg wing tender nugget patty meatball meatloaf meat
  jerky deli lunch burger hamburger bone stew stick stock broth bouillon bisque chowder chili soup noodle ramen pasta macaroni
  penne rotini linguine fettuccine lasagna ravioli tortellini gnocchi orzo couscous quinoa barley bulgur bran wheat rye grain granola
  bread bun bagel roll loaf muffin croissant biscuit baguette ciabatta pita naan tortilla taco burrito enchilada tostada wrap flatbread
  crouton crumb crust dough pie cake cupcake cheesecake cookie brownie donut doughnut danish pastry waffle pancake crepe sourdough
  pumpernickel cereal oatmeal grit flake toast cracker saltine graham pretzel popcorn chip crisp puff snack bar candy chocolate cocoa
  gum marshmallow caramel fudge licorice jello gelatin pudding popsicle sorbet sherbet gelato sundae cone sprinkle frosting icing
  sugar flour salt baking soda powder yeast cornstarch starch extract vanilla cinnamon nutmeg clove cumin curry paprika turmeric chipotle
  cayenne coriander cardamom allspice saffron spice seasoning rub marinade syrup maple molasses honey agave stevia sweetener jam jelly
  rind preserve marmalade spread oil canola vinegar cider balsamic ketchup mustard mayonnaise relish pickle caper salsa guacamole hummus dip
  dressing ranch caesar vinaigrette sauce gravy marinara alfredo pesto sriracha teriyaki barbecue worcestershire tahini paste puree
  tofu tempeh seitan kimchi sauerkraut miso seaweed nori wasabi sushi eggnog tapioca custard shortening lard
  juice water soda cola lemonade limeade punch tea coffee espresso latte seltzer sparkling tonic club ale beer wine vodka whiskey rum
  gin tequila champagne kombucha smoothie shake drink energy sport coke sprite cappuccino matcha chai decaf pod cup filter
  pizza fry tot dumpling potsticker eggroll egg burrito entree dinner meal kit frozen ice pop casserole
  soap detergent cleaner bleach softener dryer sheet starch wipe sponge scrubber brush mop broom duster disinfectant degreaser polish
  ammonia dish dishwasher laundry hand body bath toilet bathroom kitchen glass window oven floor carpet drain surface multi purpose
  stain remover rinse freshener candle insecticide trap bug spray glove bucket trash garbage bag bin liner can lid
  paper towel tissue napkin plate bowl fork knife spoon cutlery foil aluminum plastic parchment wax container freezer sandwich storage
  toothpaste toothbrush mouthwash floss shampoo conditioner deodorant antiperspirant lotion moisturizer sunscreen sunblock razor shave
  shaving shaver gel foam hairspray hair mask nail polish cotton swab ball pad tampon liner diaper bandage ointment vitamin
  aspirin ibuprofen acetaminophen antacid cough cold allergy medicine tablet capsule gummy supplement protein lip balm makeup mascara
  perfume cologne facial face wash cleanser baby formula pacifier infant toddler
  cat dog pet puppy kitten bird litter treat food kibble chew
  battery bulb light charcoal lighter match tape glue envelope pen pencil notebook flower bouquet plant soil fertilizer card gift bow
  oregano cherry snap split butterscotch peppermint spearmint root black white red yellow blue purple pink brown golden gold green
  virgin extra forest sweet sour bitter spicy mild medium sharp smoked roasted roast salted unsalted dried dry fresh raw ripe sliced
  shredded grated crushed diced chopped minced peeled ground boneless skinless whole skim reduced low lowfat fat free light lite diet
  sugarfree organic natural original classic plain regular large small jumbo mini thin thick cut center family value pack package bulk
  bunch head heart crown stalk bulb stem floret chunk piece half slice block string cube wedge ring link strip fillet filet
  concentrate condensed evaporated pulp calcium sodium less more new old fashioned style kosher sea iodized granulated powdered cane
  confectioner pure real premium select choice prime grade fancy deluxe supreme mexican italian french greek english irish chinese
  thai indian belgian german canadian caribbean atlantic pacific alaskan sockeye wild farm caught fed grass cage range
  rotisserie breaded grilled fried baked cooked uncooked steamed instant quick long short grain jasmine basmati wild arborio brown
  kidney pinto navy lima garbanzo chickpea cannellini refried garden wax snow sugar iceberg butterhead cocktail grape vine roma
  beefsteak heirloom plum hass navel valencia blood granny smith delicious bosc bartlett anjou concord seedless mixed mix blend
  assorted variety flavored unflavored scented unscented liquid refill mega ultra double triple super soft strong absorbent
  disposable reusable heavy duty lined unlined scrub antibacterial moisturizing sensitive daily complete advanced whitening
  gluten vegan vegetarian keto virgin crunchy creamy smooth chunky feather hardwood applewood hickory mesquite buffalo
  angel elbow shell bow twist stuffed layered sandwich toaster beverage tray dozen pound tang pear pearl peel pit
  cayenne jasmine lavender rose citrus tropical berry cherry punch fruit cornbread cornmeal sausage tamale quesadilla nacho
  carnation shortbread wafer truffle toffee mousse tiramisu eclair scone strudel cobbler turnover finger meringue macaroon
  steamer skillet pan baster squeeze cutlet ground kabob gyro falafel hash browns brown gummies trail nutrition
  bay leaf poultry italian lemongrass kosher msg cornish hen liver oxtail tripe tongue lox caviar surimi squid octopus calamari
  pickled hoisin oyster ponzu mirin sake coleslaw slaw macaroni potato salad antipasto charcuterie batter crisps bitters beater
`)

/** Said of a thing without making it another one. */
export const DESCRIBES = new Set(list(`
  organic fresh large small medium jumbo extra whole raw ripe natural new value pack package family size bunch each
  reduced fat low lowfat free skim vitamin d grade a aa cage range salted unsalted shredded sliced hass wt
  original classic regular plain premium select choice quality boneless skinless refill less sodium jar tub carton bottle
  mega ultra super wild caught farm unscented
`))

/** And said so only of one kind of thing. */
export const DESCRIBES_ONLY = table({
  apple: 'red green gala fuji honeycrisp granny smith pink lady', grape: 'red green seedless', tomato: 'roma vine',
  potato: 'russet yellow red gold', onion: 'yellow white', carrot: 'baby', spinach: 'baby', egg: 'brown white',
  bread: 'wheat white loaf', sourdough: 'loaf', watermelon: 'seedless', peach: 'yellow white', banana: 'yellow', pear: 'bartlett bosc anjou',
  broccoli: 'crown floret', cauliflower: 'head floret', celery: 'stalk heart', lettuce: 'head', romaine: 'heart lettuce', garlic: 'bulb',
  asparagus: 'green', cilantro: 'leaf', parsley: 'italian leaf flat', mushroom: 'white', olive: 'virgin light', bell: 'red green yellow orange', pineapple: 'chunk', cabbage: 'head green',
  pepper: 'ground', breast: 'thin cut', thigh: 'cut', bacon: 'center thick thin cut smoked hardwood', ham: 'smoked honey black forest', chop: 'center cut', steak: 'cut',
  salmon: 'atlantic sockeye fillet filet', tilapia: 'fillet filet', cod: 'fillet filet', shrimp: 'frozen peeled cooked', tuna: 'chunk light albacore',
  cheddar: 'sharp mild block', mozzarella: 'cheese', parmesan: 'cheese grated', parmigiano: 'cheese', feta: 'cheese crumb', swiss: 'slice',
  yogurt: 'plain', bean: 'can', juice: 'no pulp calcium', coffee: 'ground roast dark', tea: 'bag',
  sugar: 'white granulated cane', flour: 'white', salt: 'sea kosher iodized', oil: 'pure', rice: 'long grain', butter: 'salt', cracker: 'salt', peanut: 'dry roasted creamy crunchy smooth',
  pretzel: 'twist', pizza: 'pepperoni supreme cheese', waffle: 'frozen', fry: 'frozen', nugget: 'frozen',
  chocolate: 'bar', macaroni: 'dinner', food: 'chicken tuna salmon beef dry wet',
  toothpaste: 'mint whitening', toothbrush: 'soft', sponge: 'scrub', towel: 'roll', bag: 'kitchen drawstring', cookie: 'chunky',
  tissue: 'soft strong', paper: 'soft strong', broth: 'fat', syrup: 'pure',
})

/** One thing under several names. */
export const SAME: string[][][] = [
  ['toilet paper', 'toilet tissue', 'bath tissue', 'bathroom tissue'],
  ['trash bag', 'garbage bag', 'trash liner', 'garbage liner'],
  ['green onion', 'scallion'], ['chickpea', 'garbanzo bean', 'garbanzo', 'chick pea'], ['hamburger bun', 'burger bun'],
  ['dish soap', 'dish liquid', 'dishwashing liquid'], ['veggie', 'vegetable'], ['sparkling water', 'seltzer', 'seltzer water'],
  ['shopping bag', 'grocery bag'], ['soda water', 'club soda'], ['ground beef', 'ground chuck'],
  ['dishwasher detergent', 'dishwasher pod', 'dish detergent'], ['facial tissue', 'face tissue'],
  ['plastic wrap', 'cling wrap'], ['heavy cream', 'heavy whipping cream', 'whipping cream', 'heavy whip cream'],
  ['aluminum foil', 'tin foil'], ['shredded cheese', 'grated cheese'], ['popsicle', 'ice pop'],
  ['all purpose cleaner', 'multi purpose cleaner', 'multi surface cleaner'], ['cotton swab', 'q tip'],
  ['ketchup', 'catsup', 'tomato ketchup'], ['half half', 'half n half'], ['confectioner sugar', 'powdered sugar'],
].map((names) => names.map(list))

/** Two-word products whose second word is shortened the same way, so the first does not tell which it is. */
export const EASILY_TAKEN = new Set([
  'beef steak', 'beef stock', 'beef stick', 'beef stew', 'chicken stock', 'chicken stick', 'chicken steak', 'fish stick', 'fish steak',
  'fish stock', 'turkey stock', 'turkey stick', 'pork steak', 'pork stock', 'chuck roast', 'chuck steak', 'chicken roast',
  'potato chip', 'potato soup', 'tomato soup', 'white bread', 'wheat bread', 'white bean', 'white bun', 'wheat bun', 'wheat flour',
  'white flour', 'chicken salad', 'chicken sliced', 'turkey salad', 'turkey sliced', 'ham salad', 'ham sliced', 'egg salad', 'egg sliced',
])

/** Names of stores and makers. More of them on a line does not make it another thing. */
export const BRANDS = `
  gv, great value, ks, kirkland, signature, sig, kro, kroger, simple truth, simply nature, gg, good gather, nb, publix, heb, hcf, tj,
  trader jo, trader joe, trader joe s, mm, market pantry, lucerne, tillamook, bounty, charmin, clorox, clrx, glad, dawn, tide, gain, dole,
  chiquita, horizon, oroweat, barilla, chobani, folger, land o lake, lol, kraft, krft, heinz, friendly farm,
  os, ocean spray, equate, up up, member mark, essential everyday, food club, hannaford, wegman, meijer, safeway, aldi, walmart, target,
  costco, open nature, o organic, 365, whole food, great day farm, happy egg, eggland, eggland best, best choice, shurfine, private selection,
  philadelphia, philly, daisy, yoplait, dannon, oikos, fage, siggi, breakstone, knudsen, sargento, galbani, polly o, belgioioso, kerrygold,
  krgd, president, challenge, silk, califia, oatly, planet oat, blue diamond, fairlife, lactaid, organic valley, stonyfield, dean,
  tropicana, trop, minute maid, florida natural, mott, welch, v8, juicy juice, capri sun, gatorade, powerade, lipton, snapple, arizona,
  tyson, perdue, foster farm, bell evan, hormel, oscar mayer, jimmy dean, johnsonville, jennie o, butterball, hillshire,
  smithfield, wright, boar head, ball park, nathan, hebrew national, applegate, starkist, bumble bee, chicken of the sea, gorton,
  wonder, sara lee, pepperidge, pepperidge farm, arnold, dave killer, nature own, thoma, king hawaiian, mission, guerrero, old el paso, ortega,
  hunt, del monte, ro tel, muir glen, cento, contadina, rao, prego, ragu, bertolli, classico, vic, victoria, bush, goya, campbell, progresso,
  swanson, pacific food, knorr, green giant, bird eye, birdseye, ore ida, eggo, digiorno, red baron, tombstone, totino, stouffer, marie callender,
  jif, skippy, smucker, peter pan, bonne maman, kellogg, general mill, quaker, nabisco, keebler, pillsbury, betty crocker, duncan hine,
  king arthur, gold medal, domino, morton, mccormick, lawry, hellmann, duke, best food, hidden valley, frank red hot, kikkoman,
  la choy, huy fong, tabasco, a1, sweet baby ray, bragg, pompeian, colavita, filippo berio, crisco, wesson, pam, uncle ben, ben original,
  mahatma, zatarain, near east, lay, dorito, frito, frito lay, tostito, ruffle, pringle, cheeto, snyder, utz, ritz, triscuit, planter,
  maxwell house, starbuck, dunkin, peet, lavazza, keurig, celestial, twining, bigelow, poland spring, dasani, aquafina, fiji, la croix, perrier,
  ben jerry, haagen daz, breyer, blue bell, edy, dreyer, brawny, viva, sparkle, scott, scotty, cottonelle, angel soft, quilted northern, kleenex,
  dixie, chinet, vanity fair, hefty, ziploc, reynold, saran, solo, palmolive, joy, ajax, cascade, finish, persil, arm hammer, purex,
  downy, bounce, snuggle, lysol, windex, pledge, swiffer, mr clean, pine sol, fabuloso, method, mrs meyer, seventh generation, febreze, scotch brite,
  colgate, crest, sensodyne, aquafresh, oral b, listerine, scope, dove, dial, irish spring, softsoap, olay, ivory, suave, pantene, head shoulder,
  herbal essence, tresemme, garnier, old spice, degree, secret, axe, gillette, schick, nivea, jergen, aveeno, cetaphil, q tip,
  huggie, pampers, pamper, luv, johnson, band aid, tampax, tylenol, advil, purina, pedigree, iam, friskie, fancy feast, meow mix, blue buffalo, tidy cat
`.split(',').map((brand) => list(brand))

/** Of these, the stores' own, which nobody puts in the name of an item. */
export const STORE_BRANDS = new Set(list(`
  gv ks kirkland signature sig kro kroger gg nb publix heb hcf tj mm lucerne os lol equate wegman meijer safeway aldi walmart target costco
`))

export const UNITS = list(`oz lb lbs ct pk ml kg g gm l lt ga gl qt pt in`)
export const SIZE = /^\d+(?:x\d+)?(?:oz|z|floz|lbs?|ct|pk|pack|count|gal|ga|gl|l|lt|ltr|ml|kg|g|gm|qt|pt|dz|doz|rl|roll|ea|pc|sf|ft|in|sht)?$/
export const SIZE_WORDS = new Set([
  ...UNITS, ...list('gal gallon hg ltr floz fl dz doz dozen count and the of with pint liter rl sz pkt qty ea pc xl xxl oz z'),
])

/** Bought by the piece, so named in the plural. */
export const BY_THE_PIECE = new Set(list(`
  apple apricot avocado bagel banana bean beet berry blackberry blueberry bun carrot chip clementine cookie cracker cucumber diaper egg
  grape jalapeno lemon lentil lime mango mushroom napkin nectarine noodle nugget olive onion orange pancake pea peach pear pickle plate
  plum potato pretzel radish raisin raspberry sponge strawberry tomato tortilla towel waffle wing wipe bag thigh fry
`))
