/**
 * What receipts print, and which item of a household it is. Written before the matcher.
 * `TUNED` was looked at while making it. `HELD_OUT` is only measured: do not tune on it.
 */

export interface NameSet {
  /** Whole households, each line being matched against all the items of its own. */
  households: { items: string[]; pairs: [text: string, item: string][]; traps: string[] }[]
}

/** "TEXT | TEXT > Item" on each row. The items are the household's, with `others` beside them. */
function household(pairs: string, others: string, traps: string): NameSet['households'][number] {
  const rows = pairs.trim().split('\n').map((row) => row.split('>').map((part) => part.trim()) as [string, string])
  const list = (text: string) => text.split(/[|\n]/).map((part) => part.trim()).filter(Boolean)
  return {
    items: [...new Set([...rows.map(([, item]) => item), ...list(others)])],
    pairs: rows.flatMap(([texts, item]) => list(texts).map((text): [string, string] => [text, item])),
    /** Things this household does not have. */
    traps: list(traps),
  }
}

export const TUNED: NameSet = {
  households: [
    household(`
      CRAN JUICE | CRAN JCE | CRNBRY JCE | OS CRAN JUICE 64Z > Cranberry juice
      BNNS | ORG BNNA | BANANAS YLW > Bananas
      ORG CILANT | CILNTRO BNCH > Cilantro
      ROMA TOM | TOMATOES VINE > Tomatoes
      AVCDO HASS LG | KS ORG AVOC 6CT > Avocados
      STRWBRY 1LB | STRAWB 16Z > Strawberries
      BLUBRY PINT > Blueberries
      GRN ONION | GRN ONN BNCH > Green onions
      YEL ONION 3LB > Onions
      BBY SPNCH 5OZ | SPIN ORG > Spinach
      BRCCLI CRWN | BROC > Broccoli
      SWT POT > Sweet potatoes
      CUKE > Cucumbers
      WHL MLK | WHL MLK 1G | GV WHOLE MILK GAL > Whole milk
      ALMD MLK VAN | ALMND MILK 64Z > Almond milk
      KRGD IR BTR | BTR UNSLT 1LB | LOL BUTTER SLT > Butter
      SR CRM 16Z | DAISY SOUR CREAM > Sour cream
      CRM CHS 8Z | PHILLY CRM CHEESE > Cream cheese
      SHRD MOZZ | MOZZ SHRED 8OZ > Mozzarella
      GRK YGRT PLN | CHOB GRK YOG > Greek yogurt
      GV LG EGG 12CT | EGGS LRG AA > Eggs
      CHKN BRST | BNLS SKNLS CHKN BRST | THN SLD BRST | CHK BRST FAM PK > Chicken breast
      BNLS CKNTHIG | CHKN THGH > Chicken thighs
      CHK NUG | TYSON CHKN NGTS > Chicken nuggets
      GRND BF 80/20 | GRD BEEF 1LB | GRND BEEF 93% > Ground beef
      BCN THCK CUT | HRML BACON 12Z > Bacon
      SLMN FLT | ATL SALMN > Salmon
      SRDGH BRD | SOURDGH LOAF > Sourdough bread
      TORT FLR 10CT | FLOUR TORTLA > Flour tortillas
      HMBRG BUNS | HAMB BUN 8PK > Hamburger buns
      DICED TOM | HUNTS DCD TOM 14.5Z > Diced tomatoes
      TOM SCE 8Z > Tomato sauce
      VIC2PKSAUCE | RAOS PSTA SCE > Pasta sauce
      LEM PEP > Lemon pepper
      PNT BTR | JIF PNUT BTR CRMY | PB 16OZ > Peanut butter
      BLK BNS CAN | BUSH BLACK BEAN > Black beans
      BRN SGR 2LB > Brown sugar
      AP FLR 5LB | ALL PRPS FLOUR > All purpose flour
      XV OLV OIL | EVOO 500ML | OLIVE OL > Olive oil
      CORN FLKS | KELL CORNFLKS > Corn flakes
      ENRGY DRNK | ENERGY DRK 4PK > Energy drinks
      OJ 52Z | ORNG JCE NO PULP > Orange juice
      GRND COFF | FOLG COFFEE > Coffee
      SPRKL WTR 12PK | SPARK WATER LIME > Sparkling water
      FRZ PZZA PEP | DIGIORNO PIZZA > Frozen pizza
      VAN ICE CRM 1.5QT > Vanilla ice cream
      PPR TWL 6RL | BOUNTY PAPR TOWL > Paper towels
      TOIL PPR 12RL | BATH TISS 12PK | CHRMN TP > Toilet paper
      DISH SP | DAWN DSH SOAP 19Z > Dish soap
      HND SP REFILL | SFTSP HAND SOAP > Hand soap
      LNDRY DTRGNT | TIDE LAUND DET > Laundry detergent
      TRSH BGS 13G | GLAD TRASH BG 80CT > Trash bags
      TOOTHPST | CREST TTHPST MNT > Toothpaste
      SHMPOO | PANT SHAMP 12Z > Shampoo
      DEODRNT | DOVE DEOD > Deodorant
      KSPARMREGGIA | PARM REGG > Parmigiano Reggiano
      CRAN SCE 14Z > Cranberry sauce
      GRP JCE | WELCH GRAPE JCE > Grape juice
    `, 'Paprika | Pancake mix | Cereal | Tuna | Soy sauce | Rice | Granola bars', `
      CRAN GRAPE JCE | CRAN GRP JUICE | BUTTERMILK 1QT | BTRMLK QT | MLK CHOC BAR | COCNT MLK CAN | CHOC MLK 1QT
      APPLE JCE | PNAPL JCE | CHKN BRTH 32Z | CHKN NDL SOUP | PPR PLTS 50CT | COFFEE CRMR | COFF FLTRS
      ICE CRM CONES | SR CRM ONN CHPS | BRD CRMBS | BANANA BRD | STRWBRY JAM | BLUBRY MUFFIN | CHKN SAUS
      TOM PST 6Z | TOM SOUP | PNT BTR CUPS | ALMND BTR | CKN SALAD | TUNA SLD | SWT CORN | PEPPERONI | PEP
      BELL PEP RED | DOG FD CHKN | CAT FD SLMN | CHKN DOG TRT | DSHWSHR PODS | FAB SFTNR | ORG CHKN STK
      EGG NDLS | EGG RLLS | LQD EGG WHT | ONION RINGS FRZ | ONION PWDR | GRLC BRD | HOT DOG BUNS | OLIVES BLK
      CKG SPRAY | RICE VNGR | GRP TOMATO | GRPFRT JCE | VEG OIL 48Z | COCNT OIL | SODA WTR | WTRMLN | BF BRTH
    `),
    // Another home: the other of each two things that are easily taken for one another.
    household(`
      BTRMLK 1QT > Buttermilk
      MLK CHOC BAR > Milk chocolate
      COCNT MLK > Coconut milk
      PNAPL | PINEAPPL CHNK > Pineapple
      APL JCE 64Z | MOTTS APPL JUICE > Apple juice
      ICE CRM VAN 48Z > Ice cream
      BRD CRMBS PLN > Breadcrumbs
      CORNFLKS 18Z > Cornflakes
      CHKN BRTH LS | CHIC BROTH 32Z > Chicken broth
      PPRONI SLCD > Pepperoni
      TOM PST 6OZ > Tomato paste
      PPR PLTS 9IN > Paper plates
      EGGPLNT > Eggplant
      WTRMLN SDLS > Watermelon
      PEANUTS DRY RSTD > Peanuts
      SWT CORN 4PK > Sweet corn
      BELL PEPR GRN > Bell peppers
      CAT FD TUNA > Cat food
      DOG FD CHKN 30LB > Dog food
      SPAG 16Z | SPGHTTI > Spaghetti
      CRM MSHRM SOUP > Cream of mushroom soup
      HF & HF QT | HALF N HALF > Half and half
      PRTZL TWST > Pretzels
      SWS CHS SLC > Swiss cheese
      GRHM CRKR > Graham crackers
      MPL SYRP 12Z > Maple syrup
      BLCH 81OZ | CLRX BLEACH > Bleach
      ALUM FOIL 75SF > Aluminum foil
      DSHWSHR DETRG > Dishwasher detergent
      BDY WSH | OLAY BODY WASH > Body wash
      SPNGS SCRUB 3CT > Sponges
      HM SLCD BLK FRST > Ham
    `, 'Oatmeal | Strawberry jam | Walnuts | Salsa | Mustard | Mayonnaise | Tofu | Lentils | Honey', `
      BUTTER 1LB | BTR SLTD | MILK 1GAL | WHL MLK | APPLES GALA | APPLE SCE | TOM SCE | CORN CAN | CORN CHPS
      BREAD WHT | CHKN BRST | CHK NUG | PAPER TWL | EGGS LG | WATER 24PK | HAMBRGR BUNS | HAMB HELPER | PEAS FRZ
      GRND PEPR | DR PEPPER 12PK | RICE CRM | CHOC CHPS | CREAM HVY | CRM CHS | STRAWS 100CT | HNY MSTRD | HNYDEW
      PNT BTR | SYRUP CHOC | OAT MLK | OATS OLD FSHN | FOIL PANS | BODY LTN | GRAHAM PIE CRST | GRN BNS | SOY SCE
    `),
    // Names written short in the household itself.
    household(`
      CRANBERRY JCE | CRNBRY JCE 64Z | OS CRAN JUICE > Cran juice
      OJ | ORANGE JCE 52Z | TROP ORNG JUICE > OJ
      BATH TISSUE 12RL | TOILET PPR | TP 4PK > TP
      CHKN BRST BNLS | CHICKEN BREAST > chicken breasts
      KRO 2% MLK | 2% MILK GAL | MLK 2PCT 1G > 2% milk
      PEANUT BUTTER 16Z | PNT BTR > PB
      PARMESAN GRTD | PARM CHS > Parm
      LAUND DTRGNT > laundry det
      POTATO CHPS > Potato chips
      BRCCLI | BROCCOLI CRWN > Broc
      TOMATO KTCHP | HEINZ KETCH > Ketchup
      WHL WHT BRD > Wheat bread
      MAC CHS DNNR | KRFT MAC & CHS > Mac and cheese
      PARSLEY ITAL > Parsley
      MAYO 30Z | HELLM MAYONNAISE > Mayo
      ROMAINE HRTS | ROMN LTTCE > Romaine
      RTSRI CHKN > Rotisserie chicken
      BBQ SCE 18Z | BARBEQUE SAUCE > BBQ sauce
      GARB BAGS 30G > Garbage bags
      VEG OIL 48Z > Veggie oil
    `, `Rice | Yogurt | Limes | Zucchini | Cauliflower | Tuna fish | Croutons | Raisins | Popcorn | Vinegar | Salt
      Cinnamon | Baking soda | Vanilla extract | Turkey | Shrimp | Tissues | Razors | Dog treats | Pickles | Hummus`, `
      CRAN SCE | CRNBRY DRD | PINEAPPLE JCE | APPLE JUICE | CHKN BRTH | CHKN THGH | COCNT MILK | MLK CHOC | 1% MILK
      SKIM MLK 1G | TURKEY BCN | RICE CKS | POTATOES RUS | POT SLD | SODA CLB | SALTINES | VINEGARETTE | POPSICLES
      PPR PLATES | DOG FD | VAN WAFERS | LIMEADE | SALAMI | BRD WHT | MAC SALAD | PARSNIPS
    `),
  ],
}

export const HELD_OUT: NameSet = {
  households: [
    household(`
      ICBRG LTTCE > Iceberg lettuce
      RUST POT 5LB | RUSSET POTATO > Russet potatoes
      ASPRGS BNCH | ASPAR > Asparagus
      CELRY STLK | ORG CELERY > Celery
      BBY CRRTS 1LB > Baby carrots
      APL GALA 3LB | HNYCRSP APPLES > Apples
      CANTLP > Cantaloupe
      BLKBRY 6Z > Blackberries
      GRLC BULB | GARLC 3CT > Garlic
      RED GRP SDLS > Grapes
      PEACHS YLW > Peaches
      SKIM MLK HG | FF SKM MILK > Skim milk
      SHRP CHDR 8Z | CHEDDR CHS BLK > Cheddar cheese
      CTTG CHS 16Z | COTT CHEESE LF > Cottage cheese
      HVY WHP CRM | HEAVY CRM PT > Heavy cream
      OAT MLK 64Z | OATLY OATMILK > Oat milk
      PRK CHPS BNLS | PORK CHP FAM > Pork chops
      GRND TRKY 93/7 | JENNO GRD TURKEY > Ground turkey
      ITAL SAUS HOT | ITLN SSG > Italian sausage
      SHRMP RAW 21/25 | FRZN SHRIMP > Shrimp
      RIBEYE STK | RBEYE STEAK CH > Ribeye steak
      BAGL PLN 6CT | THOM BAGELS > Bagels
      ENG MUFF 6PK > English muffins
      HOT DG BUNS > Hot dog buns
      CNDNSD MILK | SWT COND MLK > Condensed milk
      CHKPEAS 15Z | GRBNZO BNS > Chickpeas
      JASM RICE 5LB | JSMN RICE > Jasmine rice
      SOY SCE LS | KIKKO SOY SAUCE > Soy sauce
      GRAN SGR 4LB > Sugar
      BLK PPR GRND > Black pepper
      CKN NDL SP | CMPBL CHKN NOODLE > Chicken noodle soup
      APL CDR VNGR > Apple cider vinegar
      GRN TEA 20CT | LIPTN GRN TEA > Green tea
      LMNADE 59Z | SIMPLY LEMONADE > Lemonade
      GNGR ALE 12PK > Ginger ale
      FRZ BRRY MIX > Frozen berries
      FRNCH FRY | ORE IDA FRIES > French fries
      WAFFLS FRZ | EGGO WFFL > Waffles
      ALL PRP CLNR | MULTI SURF CLNR > All purpose cleaner
      FAB SFTNR | DWNY FABRC SOFT > Fabric softener
      DRYR SHTS 80CT > Dryer sheets
      NPKNS 200CT | VNTY FAIR NAPKIN > Napkins
      FACL TISSUE | KLNX TISSUES > Facial tissue
      CNDTNR 12Z | DOVE CONDITIONR > Conditioner
      MOUTHWSH | LSTRN MTHWSH > Mouthwash
      TOOTHBRSH SFT > Toothbrushes
      CTTN SWABS > Cotton swabs
      CHSCAKE | FCTRYCHEESECK > Cheesecake
      GVSLTDCRACKER > Crackers
    `, 'Pepper jack | Nutella | Peas | Corn | Chips | Cookies | Ham | Beets | Plums', `
      APPLESCE | APPLE PIE | CELRY SALT | GRLC PWDR | GRAPE JELLY | PEACH TEA | PEA SOUP SPLT | CORN DOGS | CORN STRCH
      CORN SYRP | HAMBRGR PATTY | CHIPOTLE SCE | COOKIE DGH | BLK TEA | GRN BNS | PORK RINDS | TRKY BRST DELI
      GINGER ROOT | FRNCH BRD | FRNCH VAN CRMR | CTTN BALLS | SUGAR SNP PEAS | SGR COOKIES | GRHM CRACKRS | CRAB CAKES
      HAIR CNDTNR MSK | CHDR POPCRN | LETTCE WRAP SCE | WHP CREAM CHS | RICE NOODLE | RICE KRSP | STEAK SCE
      SHRMP COCKTL SCE | BAGEL CHPS | OAT BRAN | TURKEY JRKY | TISSUE PAPER GIFT
    `),
    household(`
      TOMATOES ROMA | ROMA TOM > Toms
      CHIX THIGH | CHICKEN THIGHS BNLS > chix thighs
      GARBAGE BGS 13G > trash bags
      DETERGENT DISHWSHR > Dishwasher det
      CREAM CHEESE 8Z | CRM CHS PHILA > Cream chz
      MOZZARELLA SHRD | MOZZ STRNG > Mozz
      AVOCADO HASS | AVCADO > Avos
      STRAWBERRIES 2LB > Strawbs
      MUSHRM WHT | SLCD MUSHROOMS > Mushrooms
      CNTR CUT BCN > Bacon
      WHOLE MILK 1G > whole milk
      APPLESAUCE CUPS | APLSCE > Applesauce
      TUNA CHNK LT > Tuna
      DORITO NACHO CHP > Tortilla chips
      BABY WIPE 80CT | HUGG BBY WIPES > Baby wipes
    `, `Beef | Butter | Eggs | Rice | Pasta | Salsa | Coffee | Sausage | Oranges | Pears | Kale | Tea | Honey | Flour | Lamb
      Cheese | Paper towels | Soap | Cream | Bread | Water | Chicken | Oil | Ketchup | Batteries | Light bulbs | Lotion`, `
      TOMATO SOUP | CRM OF WHEAT | ORANGE CHKN | RICE PDDG | PASTA SCE | COFFEE MATE | HNY NUT CHRIO | BTR PCN ICE CRM
      BTRNT SQSH | TEA TREE OIL | BRD PDDG | WTR CHSTNT | FLOUR TORTILLA | EGGNOG | EGG SLD | LAMB'S LTTCE | BF JRKY
    `),
  ],
}

/** How a matcher did on a set: the first is what may never happen. */
export interface Outcome { wrong: string[]; sure: number; offered: number; pairs: number; traps: number; missed: string[]; unsure: string[]; bothered: string[] }

export function measure(
  set: NameSet, matcher: (texts: string[], items: string[]) => { sure: string | null; likely: string[] }[],
): Outcome {
  const out: Outcome = { wrong: [], sure: 0, offered: 0, pairs: 0, traps: 0, missed: [], unsure: [], bothered: [] }
  for (const { items, pairs, traps } of set.households) {
    matcher(pairs.map(([text]) => text), items).forEach(({ sure, likely }, i) => {
      const [text, item] = pairs[i]!
      out.pairs += 1
      if (sure === item) out.sure += 1
      else if (sure !== null) out.wrong.push(`${text} > ${sure}, not ${item}`)
      if (sure === item || likely.includes(item)) out.offered += 1
      else out.missed.push(`${text} > ${item}${likely.length ? ` (offered ${likely.join(', ')})` : ''}`)
      if (sure === null && likely.includes(item)) out.unsure.push(`${text} > ${item} (offered ${likely.join(', ')})`)
    })
    matcher(traps, items).forEach(({ sure, likely }, i) => {
      out.traps += 1
      if (sure !== null) out.wrong.push(`${traps[i]} > ${sure}`)
      else if (likely.length) out.bothered.push(`${traps[i]}: ${likely.join(', ')}`)
    })
  }
  return out
}
