/** Made-up receipts in the layouts of big US chains. Every name, number and date is invented. */
import type { ReceiptLine } from '../receipt.js'

export const TODAY = '2026-12-28'

export interface Fixture { chain: string; text: string; store: string; boughtOn: string | null; lines: ReceiptLine[] }

const item = (text: string, cents: number, quantity: number | null = null, weighed = false): ReceiptLine =>
  ({ text, quantity, weighed, cents })

export const FIXTURES: Fixture[] = [
  {
    chain: 'walmart',
    store: 'Walmart',
    boughtOn: '2026-12-27',
    text: `Walmart
Save money. Live better.
( 555 ) 010 - 0142
100 EXAMPLE PKWY
SPRINGFIELD ST 00000
ST# 00000 OP# 000000 TE# 00 TR# 00000
GV WHL MLK 007874235186 F 3.48 O
GV LG EGGS 007874212709 F 2.97 O
BANANAS 000000004011KF
2.45 lb @ 1 lb /0.58      1.42 N
GV BREAD 007874201234 F 1.42 O
GV BREAD 007874201234 F 1.42 O
BOUNTY PPR TWL 003700074799 12.97 X
YOGURT CUP 003663203000 F
3 AT 1 FOR 0.68           2.04 O
** VOIDED ENTRY **
GV LG EGGS 007874212709 F 2.97-O
SUBTOTAL 22.75
TAX 1 7.000 % 0.91
TOTAL 23.66
VISA TEND 23.66
CHANGE DUE 0.00
# ITEMS SOLD 8
TC# 0000 0000 0000 0000
12/27/26  17:42:09
THANK YOU FOR SHOPPING WITH US`,
    lines: [
      item('GV WHL MLK', 348),
      item('BANANAS', 142, null, true),
      item('GV BREAD', 142),
      item('GV BREAD', 142),
      item('BOUNTY PPR TWL', 1297),
      item('YOGURT CUP', 204, 3),
    ],
  },
  {
    chain: 'target',
    store: 'TARGET',
    boughtOn: '2026-12-26',
    text: `TARGET
Springfield Commons - 555-010-0199
12/26/2026 10:14 AM
GROCERY
284-07-0110 GG MILK        NF    $3.29
211-04-0552 NB BANANAS     T     $1.00
4 @ $0.25 ea
284-02-0981 GG EGGS 12CT   NF    $2.49
Target Circle 10%               $0.25-
CLEANING
003-05-1021 CLOROX WIPES   T     $5.99
Manufacturer Coupon             -$1.00
071-09-2040 GLAD TRASH BAGS T    $9.49
SUBTOTAL                       $21.01
T = IN TAX 7.00000 on $16.48    $1.15
TOTAL                          $22.16
*0000 DEBIT TEND               $22.16
YOUR SAVINGS                    $1.25`,
    lines: [
      item('GG MILK', 329),
      item('NB BANANAS', 100, 4),
      item('GG EGGS 12CT', 224),
      item('CLOROX WIPES', 499),
      item('GLAD TRASH BAGS', 949),
    ],
  },
  {
    chain: 'costco',
    store: 'COSTCO WHOLESALE',
    boughtOn: '2026-12-20',
    text: `COSTCO WHOLESALE
Springfield #000
200 SAMPLE ROAD
Member 000000000000
E 1234567 KS ORG EGGS        8.99 E
1111111 KS PAPER TOWEL      21.99 A
0000351234 /1111111          4.00-
E 2222222 ORG BNNAS          1.99 E
E 3333333 ROTISSERIE CHKN    4.99 E
E 4444444 KS BUTTER         11.49 E
E 4444444 KS BUTTER         11.49 E
5555555 DAWN PLATINUM        9.79 A
SUBTOTAL                    66.73
TAX                          2.19
**** TOTAL                  68.92
Mastercard                  68.92
CHANGE                       0.00
TOTAL NUMBER OF ITEMS SOLD = 7
12/20/2026 14:03 000 00 000 00
INSTANT SAVINGS              4.00`,
    lines: [
      item('KS ORG EGGS', 899),
      item('KS PAPER TOWEL', 1799),
      item('ORG BNNAS', 199),
      item('ROTISSERIE CHKN', 499),
      item('KS BUTTER', 1149),
      item('KS BUTTER', 1149),
      item('DAWN PLATINUM', 979),
    ],
  },
  {
    chain: 'kroger',
    store: 'Kroger',
    boughtOn: '2026-12-22',
    text: `Kroger
300 Invented Ave
(555) 010-0133
Your cashier was Self
KRO 2% MILK               2.49 F
  SC KROGER SAVINGS       0.50-
1.86 lb @ 0.69 /lb
WT BANANAS                1.28 F
2 @ 2/5.00
KRO SHRD CHEESE           5.00 F
AVOCADO HASS              3.00 F
  2 @ 1.50
SIMPLE TRUTH CHKN BRST    8.47 F
BOTTLE DEPOSIT            0.10
KRO SPAGHETTI             1.00 F
KRO SPAGHETTI             1.00 F
   VOID KRO SPAGHETTI     1.00-
TAX                       0.00
**** BALANCE             21.84
VISA                     21.84
CHANGE                    0.00
TOTAL NUMBER OF ITEMS SOLD =    7
Fuel Points Earned Today: 21
Dec 22 2026 06:31pm`,
    lines: [
      item('KRO 2% MILK', 199),
      item('WT BANANAS', 128, null, true),
      item('KRO SHRD CHEESE', 500, 2),
      item('AVOCADO HASS', 300, 2),
      item('SIMPLE TRUTH CHKN BRST', 847),
      item('KRO SPAGHETTI', 100),
    ],
  },
  {
    chain: 'safeway',
    store: 'SAFEWAY',
    boughtOn: '2026-12-18',
    text: `SAFEWAY
Store 0000  Dir. Pat Example
400 Placeholder Blvd
Main: (555) 010-0177
GROCERY
LUCERNE MILK              3.99 S
  Regular Price           4.49
QTY 2
SIGNATURE SOUP            3.00 S
BREAD WHEAT               3.49 S
  Card Savings            0.50-
PRODUCE
0.73 lb @ $2.99 /lb
WT BROCCOLI               2.18 S
LEMONS                    1.50 S
3 QTY
REFRIG/FROZEN
TILLAMOOK BUTTER          5.49 S
  Member Savings         -1.00
TAX                       0.00
**** BALANCE             18.15
Credit Purchase          18.15
TOTAL SAVINGS            2.00
12/18/26 09:12 0000 00 0000 000`,
    lines: [
      item('LUCERNE MILK', 399),
      item('SIGNATURE SOUP', 300, 2),
      item('BREAD WHEAT', 299),
      item('WT BROCCOLI', 218, null, true),
      item('LEMONS', 150, 3),
      item('TILLAMOOK BUTTER', 449),
    ],
  },
  {
    chain: 'publix',
    store: 'Publix',
    boughtOn: '2026-12-24',
    text: `Publix
Example Village
500 Fiction Street
Store Manager: A. Sample
555-010-0111
PUBLIX LARGE EGGS            2.99 F
2 @ 2 FOR 5.00
PUBLIX PASTA                 5.00 F
    You Saved                1.00
1.52 lb @ 1.99/ lb
ONIONS YELLOW                3.02 F
ORANGE JUICE                 4.39 F
    Vendor Coupon           -1.00
CHARMIN TOILET TISS          8.99 T
Order Total                 23.39
Sales Tax                    0.63
Grand Total                 24.02
Debit Payment               24.02
Change                       0.00
Savings Summary
Vendor Coupons               1.00
12/24/2026 16:55 S0000 R000 0000 C0000`,
    lines: [
      item('PUBLIX LARGE EGGS', 299),
      item('PUBLIX PASTA', 500, 2),
      item('ONIONS YELLOW', 302, null, true),
      item('ORANGE JUICE', 339),
      item('CHARMIN TOILET TISS', 899),
    ],
  },
  {
    chain: 'trader joes',
    store: "TRADER JOE'S",
    boughtOn: '2026-12-15',
    text: `TRADER JOE'S
600 Imaginary Way
Store #000 - (555) 010-0155
OPEN 8:00AM TO 9:00PM DAILY
SALE TRANSACTION
BANANA EACH                  $1.14
  6EA @ $0.19/EA
TEMPTING TRAIL MIX           $4.49
ORG BABY SPINACH             $2.29
MILK ORGANIC WHOLE x2        $7.98
GREEK YOGURT                 $0.99
GREEK YOGURT                 $0.99
GREEK YOGURT                 $0.99
SOURDOUGH BREAD              $3.99
Items in Transaction: 10
Balance to pay              $22.86
VISA                        $22.86
THANK YOU FOR SHOPPING AT TRADER JOE'S
12-15-2026 11:20AM`,
    lines: [
      item('BANANA EACH', 114, 6),
      item('TEMPTING TRAIL MIX', 449),
      item('ORG BABY SPINACH', 229),
      item('MILK ORGANIC WHOLE', 798, 2),
      item('GREEK YOGURT', 99),
      item('GREEK YOGURT', 99),
      item('GREEK YOGURT', 99),
      item('SOURDOUGH BREAD', 399),
    ],
  },
  {
    chain: 'aldi',
    store: 'ALDI',
    boughtOn: '2026-12-19',
    text: `ALDI
Store #000
700 Made Up Lane
Springfield
445566 Whole Milk           2.89 FA
112233 Large Eggs           1.95 FA
3 x
778899 Avocados             2.07 FA
223344 Paper Towels         5.49 AB
334455 Red Grapes           2.29 FA
556677 Surface Cleaner      1.65 AB
SUBTOTAL                   16.34
B: Taxable @7.000%          0.50
AMOUNT DUE                 16.84
TOTAL                      16.84
6 ITEMS
*CUSTOMER COPY*
19DEC2026 13:05`,
    lines: [
      item('Whole Milk', 289),
      item('Large Eggs', 195),
      item('Avocados', 207, 3),
      item('Paper Towels', 549),
      item('Red Grapes', 229),
      item('Surface Cleaner', 165),
    ],
  },
]
