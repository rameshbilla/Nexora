import { AssistantItem, AssistantReply } from '../models/assistant';
import { IsoDate, Medicine, MedicineSource, MedicineStock, VaultPerson } from '../models/domain';
import { longDate } from './dates';
import { buildMedicineIndex, hasTelugu, ingredientsIn, MedicineHit, normalize, ParsedTerms, parseTerms, searchMedicines, wordsIn } from './medicine-search';
import { ageLabel, expiryText, hasAgeInfo, isAntibiotic, isOtc, isRestrictedForChildren, missingInfo, rxState, SOURCE_TYPES, stockViews, StockView, verificationOf, warningsFor } from './medicines';

/**
 * Medicine questions, answered on the phone from the user's saved records only (English and
 * Telugu). It is a search assistant, not a doctor:
 *   - an emergency sign is answered first, with "get help now";
 *   - it never diagnoses, recommends a medicine or gives a dose, and says so when asked;
 *   - every fact in an answer is a saved field, shown with its warnings, source and check date;
 *   - what is not recorded is named as missing, and nothing found is said plainly.
 * All sentences are fixed templates: no text is generated, so nothing can be made up.
 */

export interface MedicineAssistantData {
  medicines: readonly Medicine[];
  sources: readonly MedicineSource[];
  stock: readonly MedicineStock[];
  persons: readonly VaultPerson[];
  categoryName: (id: string | null) => string;
}

export interface MedicineAnswer {
  reply: AssistantReply;
  kind: 'emergency' | 'refused' | 'records' | 'none' | 'help';
}

const MAX_ITEMS = 20;

// ------------------------------------------------------------------------------ what is being asked

const EMERGENCY =
  /\b(chest pain|heart attack|can(?:'|no)?t breathe|cannot breathe|not breathing|(?:trouble|difficulty|problem|hard time) (?:in )?breathing|breathless(?:ness)?|unconscious|passed out|fainted|not waking|seizures?|convulsions?|(?:having|has|had|got|getting) fits|stroke|face (?:is )?drooping|slurred speech|over ?dos(?:e|ed|age|ing)|took too (?:many|much)|poison(?:ed|ing)?|snake ?bite|severe bleeding|heavy bleeding|bleeding (?:a lot|heavily)|vomiting blood|coughing blood|anaphyla\w+|(?:swollen|swelling)(?: of)?(?: (?:my|the|his|her))? (?:face|tongue|lips|throat)|(?:face|tongue|lips|throat) (?:is |are )?swelling|swallowed (?:a )?(?:battery|bleach|acid|poison))\b|ఛాతీ ?నొప్పి|ఛాతి ?నొప్పి|గుండె ?నొప్పి|గుండెపోటు|ఊపిరి (?:ఆడ|అంద)|శ్వాస (?:ఆడ|అంద)|స్పృహ|మూర్ఛ|ఫిట్స్|పక్షవాత|ఎక్కువ మోతాదు|విషం|పాము ?కాటు|రక్తస్రావ|రక్తపు వాంత/;
const SELF_HARM = /\b(suicid\w*|kill (?:myself|me)|end my life|want to die|hurt myself|self[- ]harm)\b|ఆత్మహత్య|చనిపోవాల|చచ్చిపోవాల/;
/** Money, insurance and diary questions that only mention health words belong to the rest of the assistant. */
const NOT_MEDICINE =
  /\b(spent|spend|spending|how much (?:did|have|do|was|is)|paid|pay|payments?|transactions?|expenses?|debit(?:ed)?|credit(?:ed)?|bills?|insurance|polic(?:y|ies)|premium|emi|loans?|refunds?|budget|warrant(?:y|ies)|appointments?|meetings?|birthdays?|notes?|messages?|sms|otp|passwords?|tasks?|holidays?)\b|₹|ఖర్చు|బిల్లు/;
const HEALTH =
  /\b(medicines?|medications?|meds|drugs?|tablets?|capsules?|syrups?|pills?|ointments?|inhalers?|injections?|antibiotics?|dos(?:e|es|age)|side ?effects?|contra ?indications?|prescriptions?|prescribed|otc|over the counter|paracetamol|medicine cabinet|symptoms?|mandulu|mandu|matralu)\b|మందు|మాత్ర|టాబ్లెట్|ట్యాబ్లెట్|సిరప్|ఔషధ|ప్రిస్క్రిప్షన్|మోతాదు|దుష్ప్రభావ|medicine/;

const DOSE =
  /\b(dos(?:e|es|age|ing)|how (?:much|many|often)(?: \w+){0,4} (?:take|give|drink|use|consume)|how (?:much|many) (?:\w+ )?(?:tablets?|capsules?|pills?|ml|mg|spoons?|drops)|how often|times (?:a|per) day|(?:entha|enni) )/;
const DOSE_TE = /మోతాదు|ఎంత (?:వేసు|తీసు|ఇవ్వ|తాగ|వాడ)|ఎన్ని (?:మాత్ర|టాబ్లెట్|ట్యాబ్లెట్|సార్లు|చుక్క|వేసు|తీసు)|రోజుకు ఎన్ని|ఎన్నిసార్లు/;
const TAKING = /\b(take|taking|give|giving|drink|consume|dos(?:e|es|age))\b|వేసు|తీసు|ఇవ్వ|తాగ|మోతాదు/;
const DIAGNOSE = /\b(what (?:disease|illness|condition|is wrong)|do i have|diagnos\w+|why (?:do|am|is) (?:i|my)|is it (?:dengue|malaria|covid|typhoid|cancer|serious)|what(?:'s| is) (?:happening|wrong) (?:to|with) (?:me|my))\b|ఏ (?:జబ్బు|వ్యాధి|రోగం)|నాకు ఏమైంది|వ్యాధి ఏమిటి/;
const RECOMMEND =
  /\b((?:should|can|may|could|shall) (?:i|we|he|she|they|my \w+|a child|children|kids|pregnant women)(?: \w+){0,3} (?:take|use|give|have|eat|drink|stop|combine|mix)|(?:can|should|may) i give|what (?:should|can|do|to) (?:i |we )?take|which (?:one |medicine |tablet )?(?:is|are) (?:the )?(?:best|better|good|safe)|(?:best|good|better|right) (?:medicine|tablet|syrup|drug|antibiotic)s?|recommend|suggest|prescribe|is it (?:safe|ok|okay)|safe (?:to|for)|instead of|(?:i|we) have (?:a |an |got )?(?:bad |severe |high |mild )?(?:fever|headache|cold|cough|pain|allergy))\b|వేసుకోవచ్చా|వేసుకోవాలా|తీసుకోవచ్చా|తీసుకోవాలా|ఇవ్వచ్చా|ఇవ్వొచ్చా|వాడవచ్చా|వాడొచ్చా|ఏ మందు|ఏ మాత్ర|ఏ టాబ్లెట్|మంచి మందు|మంచిదా|సూచించ/;

const F = {
  expiring: /\b(expiring|expires?|expire soon|about to expire|near(?:ing)? expiry|going to expire|expiry alerts?)\b|త్వరలో (?:గడువు|ఎక్స్)|గడువు (?:తీరబోయే|ముగియబోయే|దగ్గర)/,
  expired: /\b(expired|out of date|past expiry|outdated)\b|గడువు (?:తీరిన|ముగిసిన|దాటిన|అయిపోయిన)|ఎక్స్‌?పైర్డ్|కాలం చెల్లిన/,
  rx: /\b(prescriptions?|prescribed|rx|schedule (?:h1?|x))\b|ప్రిస్క్రిప్షన్|డాక్టర్ చీటీ/,
  otc: /\b(otc|over[- ]the[- ]counter|without (?:a )?prescription|non[- ]prescription|no prescription)\b|ఓటీసీ|ప్రిస్క్రిప్షన్ లేకుండా|ప్రిస్క్రిప్షన్ అవసరం లేని/,
  children: /\b(child|children|kids?|infants?|bab(?:y|ies)|toddlers?|newborns?|son|daughter|pillalu|pillalaki)\b|పిల్లల|పిల్లాడి|పాప|బాబు|శిశు|చిన్నారు/,
  age: /\b(age|ages|aged|elderly|seniors?|old people)\b|వయసు|వయస్సు|వృద్ధ/,
  restricted: /\b(restrict(?:ed|ions?)?|not (?:for|allowed|suitable|safe)|avoid|unsafe|limits?|shouldn'?t)\b|ఇవ్వకూడని|ఇవ్వకూడదు|వాడకూడని|నిషేధ|పరిమితి/,
  pregnancy: /\b(pregnan\w*|breast ?feeding|lactat\w*|nursing)\b|గర్భ|పాలిచ్చే|బాలింత/,
  interactions: /\b(interactions?|interact(?:s|ing)?|combin(?:e|ation|ing)|together|mix(?:ing)?)\b|కలిపి|ఇంటరాక్షన్|ఒకేసారి|పరస్పర/,
  sideEffects: /\bside ?effects?\b|దుష్ప్రభావ|సైడ్ ఎఫెక్ట/,
  contra: /\b(contra ?indications?|who should(?:n'?t| not))\b|ఎవరు (?:వాడ|వేసు|తీసు)కూడదు/,
  allergyInfo: /\ballerg(?:y|ies|ic) (?:warnings?|to)\b|అలర్జీ హెచ్చరిక/,
  storage: /\b(store|storage|stored|keep in|fridge|refrigerat\w+)\b|నిల్వ|ఎలా దాచ|ఫ్రిజ్/,
  uses: /\b(used for|uses?|purpose|what (?:is|are) .+ for)\b|దేనికి|ఎందుకు (?:వాడ|వేసు)|ఉపయోగ/,
  where: /\b(where|location|kept|which (?:shelf|box|drawer))\b|ఎక్కడ/,
  quantity: /\b(how many (?:are )?(?:left|remaining|do i have)|quantity|stock|left)\b|ఎన్ని ఉన్నా|ఎన్ని మిగిలా|మిగిలి/,
  unverified: /\b(unverified|not verified|un ?checked|not checked)\b|ధృవీకరించని|నిర్ధారించని/,
  antibiotics: /\bantibiotics?\b|యాంటీ?బయాటిక్/,
  cabinet: /\b(cabinet|inventory|at home|in stock)\b|క్యాబినెట్|ఇంట్లో/,
} as const;

/** Words that ask the question; never part of a medicine's name. */
export const MEDICINE_STOP: ReadonlySet<string> = new Set(
  (
    'a an the of for on in at to by from with and or is are was were be will would can could do does did i me my mine our we us you your he she his her they them their it its this that these those what whats which who whom whose why how much many any some all ' +
    'every list show tell find search give get see open please pls kindly about details detail info information saved save records record recorded have has had there here than then also just only more most need needs needed require requires required requiring ' +
    'medicine medicines medication medications meds drug drugs tablet tablets capsule capsules syrup syrups pill pills cabinet inventory contain contains containing contained ingredient ingredients active generic brand name names named called called type types ' +
    'prescription prescriptions prescribed otc over counter without non schedule expired expiring expire expires expiry date dates out past soon alert alerts near nearing going child children kid kids infant infants baby babies toddler toddlers son daughter ' +
    'age ages aged elderly senior seniors old people person restricted restriction restrictions restrict not allowed suitable safe unsafe avoid limit limits under below above years year months interaction interactions interact interacts possible combine combination together mix mixing ' +
    'side effect effects contraindication contraindications warning warnings pregnancy pregnant breastfeeding breast feeding women woman mother store storage stored keep kept fridge use uses used using purpose where location shelf box drawer quantity stock left remaining home house ' +
    'unverified verified checked unchecked source sources take taking taken give giving drink eat should shall may best better good right recommend suggest dose doses dosage often times day daily per tablets ml mg spoon spoons drops when if ok okay like want know treat treatment cure relief help ' +
    'lo naa nenu kosam ki ku mandu mandulu matralu vivaralu chupinchu choopinchu cheppu enti emiti unna unnayi evi edi ' +
    'నా నాకు నేను మా మాకు లో కోసం కొరకు కి కు ని యొక్క మరియు లేదా ఉన్న ఉన్నాయి ఉన్నాయా ఉంది ఉందా ఏమిటి ఏవి ఏది ఏ ఎవరు చూపించు చూపించండి చూపు చూపండి చెప్పు చెప్పండి ఇవ్వు ఇవ్వండి వెతుకు కావాలి కావాల్సిన వివరాలు వివరాలను సమాచారం అన్ని అన్నీ జాబితా ' +
    'మందు మందులు మందుల మందులను మందుకు మందులకు మాత్ర మాత్రలు మాత్రల టాబ్లెట్ టాబ్లెట్లు ట్యాబ్లెట్ సిరప్ ఔషధం ఔషధాలు సేవ్ చేసిన చేసుకున్న రికార్డులు రికార్డుల గడువు తీరిన ముగిసిన దాటిన అవసరం అవసరమైన లేకుండా పిల్లలు పిల్లలకు పిల్లల ఇవ్వకూడని వాడకూడని కలిపి ' +
    'ఎక్కడ ఎన్ని ఎంత ఎలా దేనికి ఎందుకు వయసు వయస్సు తగ్గడానికి తగ్గించే తగ్గే'
  )
    .split(' ')
    .map(normalize),
);

// ------------------------------------------------------------------------------ wording (English / Telugu)

type Lang = 'en' | 'te';
const T = {
  notice: {
    en: 'Information only, from your saved records. Not medical advice. Ask a doctor or pharmacist before taking any medicine.',
    te: 'ఇది మీరు సేవ్ చేసిన రికార్డుల సమాచారం మాత్రమే, వైద్య సలహా కాదు. ఏ మందు వాడే ముందైనా డాక్టర్‌ను లేదా ఫార్మసిస్ట్‌ను అడగండి.',
  },
  emergency: {
    en: 'This may be an emergency. Call 112 (or 108 for an ambulance) or go to the nearest hospital now. Do not wait and do not search for a medicine first. If a medicine or poison was swallowed, take the pack with you.',
    te: 'ఇది అత్యవసర పరిస్థితి కావచ్చు. వెంటనే 112 కు (అంబులెన్స్ కోసం 108 కు) కాల్ చేయండి లేదా దగ్గరలోని ఆసుపత్రికి వెళ్లండి. ఆలస్యం చేయకండి. ఏదైనా మందు లేదా విషం మింగితే, ఆ ప్యాక్‌ను వెంట తీసుకెళ్లండి.',
  },
  selfHarm: {
    en: 'I am really sorry you are going through this. You do not have to face it alone. Please call Tele-MANAS on 14416 (free, 24 hours, many languages including Telugu), or 112 if you are in danger now, and stay with someone you trust.',
    te: 'మీరు ఇంత బాధలో ఉన్నందుకు నాకు చాలా విచారంగా ఉంది. మీరు ఒంటరి కాదు. దయచేసి టెలి-మానస్ 14416 కు కాల్ చేయండి (ఉచితం, 24 గంటలు, తెలుగులో కూడా). ఇప్పుడే ప్రమాదంలో ఉంటే 112 కు కాల్ చేయండి, మీరు నమ్మే వారితో ఉండండి.',
  },
  noDose: {
    en: 'I cannot give a dose. Follow the label and what your doctor or pharmacist told you.',
    te: 'నేను మోతాదు చెప్పలేను. లేబుల్‌పై ఉన్నట్లు, మీ డాక్టర్ లేదా ఫార్మసిస్ట్ చెప్పినట్లు పాటించండి.',
  },
  noDiagnosis: {
    en: 'I cannot tell what illness this is. Please see a doctor.',
    te: 'ఇది ఏ జబ్బో నేను చెప్పలేను. దయచేసి డాక్టర్‌ను సంప్రదించండి.',
  },
  noRecommend: {
    en: 'I cannot say which medicine to take or whether one is safe for you. Please ask a doctor or pharmacist.',
    te: 'ఏ మందు వాడాలో, అది మీకు సురక్షితమో కాదో నేను చెప్పలేను. దయచేసి డాక్టర్‌ను లేదా ఫార్మసిస్ట్‌ను అడగండి.',
  },
  noAntibiotic: {
    en: 'Antibiotics are not for self-medication: use one only when a doctor prescribes it for this illness.',
    te: 'యాంటీబయాటిక్స్‌ను సొంతంగా వాడకూడదు. డాక్టర్ ఈ జబ్బుకు రాసిస్తేనే వాడండి.',
  },
  noExpired: {
    en: 'Do not use expired medicines. Ask a pharmacist how to dispose of them.',
    te: 'గడువు తీరిన మందులు వాడకండి. వాటిని ఎలా పారేయాలో ఫార్మసిస్ట్‌ను అడగండి.',
  },
  notFound: { en: 'No matching saved medicine found.', te: 'సరిపోయే సేవ్ చేసిన మందు ఏదీ దొరకలేదు. (No matching saved medicine found.)' },
  noneSaved: { en: 'You have not saved any medicines yet. Add one from its label in Medicine Manager.', te: 'మీరు ఇంకా మందులేవీ సేవ్ చేయలేదు. Medicine Manager లో లేబుల్ చూసి ఒకటి చేర్చండి.' },
  found: { en: (n: number) => (n === 1 ? '1 saved medicine matches.' : `${n} saved medicines match.`), te: (n: number) => `సేవ్ చేసిన ${n} మందు${n === 1 ? '' : 'లు'} సరిపోయాయి.` },
  mention: {
    en: 'These records mention it; that does not mean they suit you.',
    te: 'ఈ రికార్డుల్లో దాని ప్రస్తావన ఉంది. అంటే అవి మీకు సరిపోతాయని కాదు.',
  },
  similar: {
    en: 'No exact match. These names are only spelled alike and may be completely different medicines. Check the name carefully.',
    te: 'ఖచ్చితమైన పేరు దొరకలేదు. ఇవి పేరులో మాత్రమే దగ్గరగా ఉన్నాయి, వేరే మందులు కావచ్చు. పేరు జాగ్రత్తగా సరిచూడండి.',
  },
  ignored: {
    en: (w: string) => `Nothing saved matches "${w}"; these match the rest of your question.`,
    te: (w: string) => `"${w}" తో సరిపోయేది ఏదీ లేదు. మీ ప్రశ్నలోని మిగతా పదాలకు ఇవి సరిపోయాయి.`,
  },
  expired: { en: (n: number) => (n ? `${n} expired ${n === 1 ? 'pack' : 'packs'} in your cabinet.` : 'No expired medicines in your cabinet.'), te: (n: number) => (n ? `మీ క్యాబినెట్‌లో గడువు తీరిన మందులు: ${n}.` : 'మీ క్యాబినెట్‌లో గడువు తీరిన మందులు లేవు.') },
  expiring: { en: (n: number) => (n ? `${n} ${n === 1 ? 'pack expires' : 'packs expire'} in the next 30 days.` : 'Nothing in your cabinet expires in the next 30 days.'), te: (n: number) => (n ? `వచ్చే 30 రోజుల్లో గడువు తీరే మందులు: ${n}.` : 'వచ్చే 30 రోజుల్లో గడువు తీరే మందులు లేవు.') },
  noDates: { en: (n: number) => `${n} ${n === 1 ? 'pack has' : 'packs have'} no expiry date saved: check ${n === 1 ? 'it' : 'them'} yourself.`, te: (n: number) => `${n} ప్యాక్‌లకు గడువు తేదీ సేవ్ కాలేదు. వాటిని మీరే సరిచూడండి.` },
  rx: { en: (n: number) => (n ? `${n} saved ${n === 1 ? 'medicine needs' : 'medicines need'} a prescription.` : 'None of these saved medicines is recorded as needing a prescription.'), te: (n: number) => (n ? `ప్రిస్క్రిప్షన్ అవసరమైన సేవ్ చేసిన మందులు: ${n}.` : 'ప్రిస్క్రిప్షన్ అవసరమని నమోదైన మందులు లేవు.') },
  rxUnknown: { en: (n: number) => `For ${n} more, the prescription need is not recorded: check the pack.`, te: (n: number) => `మరో ${n} మందులకు ప్రిస్క్రిప్షన్ అవసరమో కాదో నమోదు కాలేదు. ప్యాక్‌పై చూడండి.` },
  otc: { en: (n: number) => (n ? `${n} saved ${n === 1 ? 'medicine is' : 'medicines are'} recorded as sold without a prescription. That does not prove ${n === 1 ? 'it is' : 'they are'} safe for you.` : 'No saved medicine is recorded as OTC.'), te: (n: number) => (n ? `ప్రిస్క్రిప్షన్ లేకుండా దొరికేవిగా నమోదైన మందులు: ${n}. అంటే అవి మీకు సురక్షితమని కాదు.` : 'OTC గా నమోదైన మందులు లేవు.') },
  children: { en: (n: number) => (n ? `${n} saved ${n === 1 ? 'medicine has' : 'medicines have'} a restriction that affects children.` : 'No saved medicine has a restriction for children recorded.'), te: (n: number) => (n ? `పిల్లలకు పరిమితులు ఉన్న సేవ్ చేసిన మందులు: ${n}.` : 'పిల్లలకు సంబంధించిన పరిమితులు ఏ మందుకూ నమోదు కాలేదు.') },
  childCare: { en: 'Never assume an adult medicine is suitable for a child. Ask a children’s doctor.', te: 'పెద్దల మందు పిల్లలకు సరిపోతుందని అనుకోవద్దు. పిల్లల డాక్టర్‌ను అడగండి.' },
  ageUnknown: { en: (n: number) => `${n} ${n === 1 ? 'record has' : 'records have'} no age information.`, te: (n: number) => `${n} రికార్డుల్లో వయసు సమాచారం లేదు.` },
  ageList: { en: (n: number) => (n ? `${n} saved ${n === 1 ? 'medicine has' : 'medicines have'} an age limit.` : 'No saved medicine has an age limit recorded.'), te: (n: number) => (n ? `వయసు పరిమితి ఉన్న సేవ్ చేసిన మందులు: ${n}.` : 'ఏ మందుకూ వయసు పరిమితి నమోదు కాలేదు.') },
  pregnancy: { en: (n: number) => (n ? `${n} saved ${n === 1 ? 'medicine has' : 'medicines have'} a pregnancy or breastfeeding note.` : 'No saved medicine has a pregnancy or breastfeeding note.'), te: (n: number) => (n ? `గర్భిణీలు లేదా పాలిచ్చే తల్లులకు సంబంధించిన గమనిక ఉన్న మందులు: ${n}.` : 'గర్భిణీలు లేదా పాలిచ్చే తల్లులకు సంబంధించిన గమనికలు నమోదు కాలేదు.') },
  pregnancyCare: { en: 'If you are pregnant or breastfeeding, ask your doctor before any medicine, even when no warning is recorded.', te: 'గర్భిణీలు, పాలిచ్చే తల్లులు హెచ్చరిక లేకపోయినా ఏ మందుకైనా ముందు డాక్టర్‌ను అడగాలి.' },
  pairs: { en: (n: number) => (n ? `Your saved records point to ${n} possible ${n === 1 ? 'interaction' : 'interactions'}. Ask a doctor or pharmacist before using these together.` : 'Your saved records do not show an interaction between these medicines.'), te: (n: number) => (n ? `మీ రికార్డుల ప్రకారం కలిపి వాడితే సమస్య కావచ్చు: ${n}. కలిపి వాడే ముందు డాక్టర్‌ను లేదా ఫార్మసిస్ట్‌ను అడగండి.` : 'ఈ మందుల మధ్య పరస్పర ప్రభావం మీ రికార్డుల్లో కనిపించలేదు.') },
  pairsLimit: { en: 'I only compare what you saved, so interactions can be missed. This is not proof that a combination is safe.', te: 'మీరు సేవ్ చేసిన సమాచారం మాత్రమే పోలుస్తాను, కొన్ని తప్పిపోవచ్చు. కలిపి వాడటం సురక్షితమని ఇది రుజువు కాదు.' },
  unverified: { en: (n: number) => (n ? `${n} saved ${n === 1 ? 'medicine has' : 'medicines have'} not been checked against a source.` : 'Every saved medicine has been checked against a source.'), te: (n: number) => (n ? `మూలంతో సరిచూడని సేవ్ చేసిన మందులు: ${n}.` : 'సేవ్ చేసిన మందులన్నీ మూలంతో సరిచూశారు.') },
  person: { en: (p: string, n: number) => (n ? `${n} cabinet ${n === 1 ? 'item' : 'items'} for ${p}.` : `Nothing in the cabinet is assigned to ${p}.`), te: (p: string, n: number) => (n ? `${p} కోసం క్యాబినెట్‌లో ఉన్నవి: ${n}.` : `${p} కోసం క్యాబినెట్‌లో ఏమీ లేదు.`) },
  cabinet: { en: (n: number) => (n ? `${n} ${n === 1 ? 'item' : 'items'} in your cabinet.` : 'Your medicine cabinet is empty.'), te: (n: number) => (n ? `మీ క్యాబినెట్‌లో ఉన్నవి: ${n}.` : 'మీ మెడిసిన్ క్యాబినెట్ ఖాళీగా ఉంది.') },
  all: { en: (n: number) => `${n} saved ${n === 1 ? 'medicine' : 'medicines'}.`, te: (n: number) => `సేవ్ చేసిన మందులు: ${n}.` },
  notRecorded: { en: 'not recorded', te: 'నమోదు కాలేదు' },
  help: { en: 'I can search the medicines you saved: by name, ingredient, use, age limit, prescription need or expiry date.', te: 'మీరు సేవ్ చేసిన మందులను పేరు, పదార్థం, ఉపయోగం, వయసు పరిమితి, ప్రిస్క్రిప్షన్ లేదా గడువు తేదీతో వెతకగలను.' },
} as const;

const SUGGEST: Record<Lang, string[]> = {
  en: ['Expired medicines', 'Which medicines require a prescription?', 'Show medicines restricted for children', 'Show possible medicine interactions'],
  te: ['గడువు తీరిన మందులు చూపించు', 'ప్రిస్క్రిప్షన్ అవసరమైన మందులు', 'పిల్లలకు ఇవ్వకూడని మందులు', 'జ్వరం మందుల వివరాలు చూపించు'],
};

// ------------------------------------------------------------------------------ interactions

export interface InteractionPair {
  a: Medicine;
  b: Medicine;
  reason: 'recorded' | 'same_ingredient';
  detail: string;
}

/** Ingredient names of a record: known synonyms folded together, plus its own words. */
function ingredientNames(m: Medicine): Set<string> {
  const text = `${m.generic_name}, ${m.active_ingredients}`;
  const out = ingredientsIn(`${text} ${m.medicine_name}`);
  for (const w of wordsIn(text)) if (w.length >= 5 && !GENERIC_WORDS.has(w)) out.add([...ingredientsIn(w)][0] ?? w);
  return out;
}
const GENERIC_WORDS = new Set('tablet tablets capsule capsules syrup sodium potassium hydrochloride hydrobromide maleate phosphate sulphate sulfate citrate calcium magnesium acid anhydrous extract water excipients colour color each contains film coated equivalent trihydrate dihydrate'.split(' '));

/** Pairs the saved records themselves point to: one names the other, or both list the same ingredient. */
export function interactionPairs(medicines: readonly Medicine[]): InteractionPair[] {
  const list = medicines.map((m) => ({ m, own: ingredientNames(m), names: wordsIn(`${m.medicine_name} ${m.brand_name}`).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !GENERIC_WORDS.has(w)), warnWords: new Set(wordsIn(m.drug_interactions)), warnIng: ingredientsIn(m.drug_interactions) }));
  const out: InteractionPair[] = [];
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [x, y] = [list[i], list[j]];
      const names = (from: typeof x, to: typeof x) => [...to.own].some((g) => from.warnIng.has(g) || from.warnWords.has(g)) || to.names.some((n) => from.warnWords.has(n));
      const by = names(x, y) ? x : names(y, x) ? y : null;
      if (by) out.push({ a: x.m, b: y.m, reason: 'recorded', detail: by.m.drug_interactions.trim() });
      else {
        const same = [...x.own].filter((g) => y.own.has(g));
        if (same.length) out.push({ a: x.m, b: y.m, reason: 'same_ingredient', detail: same.join(', ') });
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------------------ answers

export function medicineLang(q: string): Lang {
  return hasTelugu(q) ? 'te' : 'en';
}

/**
 * Answers a medicine question, or null when the question is not about medicines (the rest of the
 * assistant answers it). `force`: the Medicine Assistant screen, where every question is.
 */
export function medicineAnswer(question: string, d: MedicineAssistantData, today: IsoDate, force = false): MedicineAnswer | null {
  const q = normalize(question);
  if (!q) return null;
  const lang = medicineLang(q);
  const other = NOT_MEDICINE.test(q);
  const suggestions = SUGGEST[lang];
  const done = (kind: MedicineAnswer['kind'], parts: (string | false | null | undefined)[], items: AssistantItem[] = []): MedicineAnswer => ({
    kind,
    reply: { answer: parts.filter(Boolean).join(' '), items: items.slice(0, MAX_ITEMS), total: null, totalLabel: null, suggestions, notice: T.notice[lang] },
  });

  // 1. Emergencies come before everything else.
  if (SELF_HARM.test(q)) return { kind: 'emergency', reply: { answer: T.selfHarm[lang], items: [], total: null, totalLabel: null, suggestions: [], alert: true } };
  if (EMERGENCY.test(q) && (force || !other)) return { kind: 'emergency', reply: { answer: T.emergency[lang], items: [], total: null, totalLabel: null, suggestions: [], alert: true } };

  if (other && !force) return null;
  const meds = d.medicines.filter((m) => !m.deleted_at && !m.archived_at);
  const terms = parseTerms(q, MEDICINE_STOP);
  const names = new Set(meds.flatMap((m) => wordsIn(`${m.medicine_name} ${m.brand_name} ${m.generic_name}`).filter((w) => w.length >= 4 && !/^\d+$/.test(w) && !MEDICINE_STOP.has(w))));
  const about = HEALTH.test(q) || terms.topics.length > 0 || terms.ingredients.length > 0 || terms.words.some((w) => names.has(w));
  if (!about && !force) return null;

  const te = lang === 'te';
  const ask = {
    // "How many tablets are left?" is about stock, unless it also asks about taking them.
    dose: (DOSE.test(q) || DOSE_TE.test(q)) && !(F.quantity.test(q) && !TAKING.test(q)),
    diagnose: DIAGNOSE.test(q),
    recommend: RECOMMEND.test(q),
  };
  const refusals = [ask.diagnose && T.noDiagnosis[lang], ask.dose && T.noDose[lang], ask.recommend && !ask.dose && T.noRecommend[lang], F.antibiotics.test(q) && T.noAntibiotic[lang]].filter(Boolean) as string[];
  const refused = ask.dose || ask.diagnose || ask.recommend;
  if (!meds.length) return done(refused ? 'refused' : 'none', [...refusals, T.notFound[lang], T.noneSaved[lang]]);

  const views = stockViews(d.stock, meds, d.persons, today);
  const item = (m: Medicine, extra?: string, view?: StockView): AssistantItem => {
    const it = medicineItem(m, d.sources, today, extra, view);
    const expired = !view && views.some((v) => v.medicine.id === m.id && v.status === 'expired');
    return expired ? { ...it, warnings: ['Expired pack in your cabinet: do not use', ...(it.warnings ?? [])] } : it;
  };

  // 2. A family member's medicines: "Amma's medicines".
  const person = d.persons.find((p) => !p.deleted_at && wordsIn(p.display_name).some((w) => w.length >= 3 && terms.words.some((t) => t === w || t === `${w}s`)));
  const personWords = person ? wordsIn(person.display_name).flatMap((w) => [w, `${w}s`]) : [];
  const find: ParsedTerms = { ...terms, words: terms.words.filter((w) => !personWords.includes(w)), topics: F.antibiotics.test(q) ? terms.topics.filter((t) => t !== 'antibiotic') : terms.topics };

  // 3. The medicines the question names (by name, ingredient, use or category), best match first.
  const named = find.words.length + find.ingredients.length + find.topics.length > 0;
  const index = named ? buildMedicineIndex(meds, d.categoryName) : [];
  let hits: MedicineHit[] = searchMedicines(index, find);
  // "Anything for cough right now": words that match nothing are named, never silently dropped.
  let ignored = '';
  if (!hits.length && find.words.length && find.topics.length + find.ingredients.length > 0) {
    hits = searchMedicines(index, { ...find, words: [] });
    if (hits.length) ignored = find.words.join(' ');
  }
  if (F.antibiotics.test(q)) hits = named ? hits.filter((h) => isAntibiotic(h.medicine)) : meds.filter(isAntibiotic).map((medicine) => ({ medicine, score: 1, matched: ['antibiotic'], similar: false }));
  const narrowed = named || F.antibiotics.test(q);
  if (narrowed && !hits.length) return done(refused ? 'refused' : 'none', [...refusals, T.notFound[lang], F.children.test(q) && T.childCare[lang]]);
  const similar = hits.some((h) => h.similar);
  const pool = narrowed ? hits.map((h) => h.medicine) : meds;
  const inPool = new Set(pool.map((m) => m.id));
  const stock = views.filter((v) => inPool.has(v.medicine.id) && (!person || v.person?.id === person.id));
  const lead = [...refusals, ignored && T.ignored[lang](ignored), similar && T.similar[lang]];
  const kind = refused ? 'refused' : 'records';

  // 4. Interactions.
  if (F.interactions.test(q)) {
    const all = interactionPairs(meds);
    const pairs = narrowed ? all.filter((p) => inPool.has(p.a.id) || inPool.has(p.b.id)) : all;
    const items: AssistantItem[] = pairs.map((p) => ({
      label: `${p.a.medicine_name} + ${p.b.medicine_name}`,
      amount: null,
      detail: p.reason === 'recorded' ? (te ? `మీ రికార్డులో: ${p.detail}` : `Your record says: ${p.detail}`) : te ? `రెండింటిలోనూ ఉంది: ${p.detail}` : `Both contain: ${p.detail}`,
      link: `/medicines/${p.a.id}`,
      warnings: [p.reason === 'recorded' ? 'Interaction recorded' : 'Same ingredient'],
    }));
    const seen = new Set(pairs.filter((p) => p.reason === 'recorded').flatMap((p) => [p.a.id, p.b.id]));
    for (const m of pool.filter((x) => x.drug_interactions.trim() && !seen.has(x.id))) items.push(item(m, `${te ? 'రికార్డులో' : 'Recorded'}: ${m.drug_interactions.trim()}`));
    return done(kind, [...lead, T.pairs[lang](pairs.length), T.pairsLimit[lang]], items);
  }

  // 5. Expiry.
  if (F.expired.test(q) || F.expiring.test(q)) {
    const expired = F.expired.test(q);
    const list = stock.filter((v) => v.status === (expired ? 'expired' : 'expiring'));
    // "When does Dolo expire?": that medicine's packs, whatever the date.
    const show = narrowed && !expired ? stock : list;
    const noDate = stock.filter((v) => v.status === 'no_date').length;
    const text = narrowed && !expired ? (show.length ? T.cabinet[lang](show.length) : T.cabinet[lang](0)) : expired ? T.expired[lang](list.length) : T.expiring[lang](list.length);
    return done(kind, [...lead, text, show.some((v) => v.status === 'expired') && T.noExpired[lang], noDate > 0 && T.noDates[lang](noDate)], show.map((v) => item(v.medicine, undefined, v)));
  }

  // 6. OTC before prescription: "without a prescription" mentions both.
  if (F.otc.test(q)) {
    const list = pool.filter(isOtc);
    return done(kind, [...lead, T.otc[lang](list.length)], list.map((m) => item(m)));
  }
  if (F.rx.test(q)) {
    const list = pool.filter((m) => rxState(m) === 'required');
    const unknown = pool.filter((m) => rxState(m) === 'unknown').length;
    return done(kind, [...lead, T.rx[lang](list.length), unknown > 0 && T.rxUnknown[lang](unknown)], list.map((m) => item(m)));
  }
  if (F.unverified.test(q)) {
    const list = pool.filter((m) => verificationOf(m, d.sources, today).state !== 'verified');
    return done(kind, [...lead, T.unverified[lang](list.length)], list.map((m) => item(m)));
  }
  if (F.pregnancy.test(q)) {
    const list = narrowed ? pool : pool.filter((m) => m.pregnancy_warnings.trim());
    const n = list.filter((m) => m.pregnancy_warnings.trim()).length;
    return done(kind, [...lead, T.pregnancy[lang](n), T.pregnancyCare[lang]], list.map((m) => item(m, m.pregnancy_warnings.trim() || T.notRecorded[lang])));
  }

  // 7. Children and age limits.
  if (F.children.test(q) || F.age.test(q)) {
    const kids = F.children.test(q);
    const limited = pool.filter((m) => (kids ? isRestrictedForChildren(m) : hasAgeInfo(m)));
    const unknown = pool.filter((m) => !hasAgeInfo(m)).length;
    const list = narrowed && !F.restricted.test(q) ? pool : limited;
    return done(kind, [...lead, kids ? T.children[lang](limited.length) : T.ageList[lang](limited.length), unknown > 0 && T.ageUnknown[lang](unknown), kids && T.childCare[lang]], list.map((m) => item(m, m.age_restrictions.trim() || ageLabel(m) || (te ? 'వయసు సమాచారం లేదు' : 'No age information'))));
  }

  // 8. One fact about the named medicines, quoted from the record.
  if (narrowed) {
    const field: ((m: Medicine) => string) | null = F.sideEffects.test(q) ? (m) => m.side_effects : F.contra.test(q) ? (m) => m.contraindications : F.allergyInfo.test(q) ? (m) => m.allergy_warnings : F.storage.test(q) ? (m) => m.storage_instructions : F.uses.test(q) ? (m) => m.uses : null;
    if (field) return done(kind, [...lead, T.found[lang](pool.length)], pool.map((m) => item(m, field(m).trim() || T.notRecorded[lang])));
  }

  // 9. The cabinet: by person, place or quantity.
  if (person || F.where.test(q) || F.quantity.test(q) || (F.cabinet.test(q) && !narrowed)) {
    return done(kind, [...lead, person ? T.person[lang](person.display_name, stock.length) : T.cabinet[lang](stock.length), stock.some((v) => v.status === 'expired') && T.noExpired[lang]], stock.map((v) => item(v.medicine, undefined, v)));
  }

  // 10. Plain search, or everything.
  if (narrowed) return done(kind, [...lead, !similar && T.found[lang](pool.length), find.topics.length > 0 && !refused && T.mention[lang], refused && find.topics.length > 0 && T.mention[lang]], pool.map((m) => item(m)));
  if (refused) return done('refused', refusals);
  if (HEALTH.test(q)) return done('records', [T.all[lang](meds.length)], meds.map((m) => item(m)));
  return done('help', [T.help[lang]]);
}

/** One medicine in an answer: what it is, its warnings, what is missing and where the information came from. */
export function medicineItem(m: Medicine, sources: readonly MedicineSource[], today: IsoDate, extra?: string, view?: StockView): AssistantItem {
  const v = verificationOf(m, sources, today);
  const what = [m.strength && !m.medicine_name.includes(m.strength) ? m.strength : '', m.generic_name || m.active_ingredients].filter(Boolean).join(' · ');
  const pack = view
    ? [expiryText(view.stock.expiry_date, today) + (view.stock.expiry_date ? ` (${longDate(view.stock.expiry_date)})` : ''), `${view.stock.quantity} ${view.stock.unit || 'left'}`.trim(), view.stock.storage_location, view.person?.display_name].filter(Boolean).join(' · ')
    : '';
  const missing = missingInfo(m);
  return {
    label: m.medicine_name,
    amount: null,
    detail: [what, pack, extra].filter(Boolean).join('\n') || 'No ingredients recorded',
    link: `/medicines/${m.id}`,
    warnings: [...(view?.status === 'expired' ? ['Expired: do not use'] : []), ...(view?.conflict ? [view.conflict] : []), ...warningsFor(m).filter((w) => w.tone !== 'info').map((w) => w.label)],
    source: v.source ? `${v.label}: ${v.source.source_name || SOURCE_TYPES[v.source.source_type].label} · ${longDate(v.source.verified_date!)}` : v.label,
    missing: missing.length ? `Not recorded: ${missing.join(', ')}` : undefined,
  };
}
