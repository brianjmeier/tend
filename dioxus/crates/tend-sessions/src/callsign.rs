//! The plant word a session is called by, derived from its id so every machine mints the same one.
//! No word is `s`, so no callsign starts with `s-` and none reads as a session id.

use std::collections::BTreeSet;

use tend_wire::next::SessionId;

const WORDS: [&str; 264] = [
    "acacia", "acorn", "agave", "alder", "alfalfa", "almond", "aloe", "alyssum", "amaranth", "anemone",
    "angelica", "anise", "apricot", "artichoke", "arugula", "aspen", "aster", "azalea", "bamboo", "banksia",
    "banyan", "baobab", "barberry", "barley", "basil", "bayberry", "beech", "beetroot", "begonia", "bergamot",
    "bilberry", "birch", "bluebell", "borage", "boxwood", "bracken", "bramble", "briar", "broccoli", "bryony",
    "buckeye", "buckwheat", "bulrush", "burdock", "buttercup", "butternut", "cabbage", "calendula", "camellia", "camphor",
    "campion", "caraway", "cardamom", "carrot", "cassia", "catkin", "catnip", "cattail", "celandine", "celeriac",
    "celery", "chamomile", "chard", "chervil", "chestnut", "chickpea", "chicory", "chive", "cilantro", "cinnamon",
    "citron", "clary", "clematis", "clover", "columbine", "comfrey", "coriander", "cowslip", "cranberry", "crocus",
    "cumin", "cyclamen", "daffodil", "dahlia", "daikon", "daisy", "damson", "dandelion", "dill", "dogwood",
    "ebony", "echinacea", "edelweiss", "endive", "eyebright", "fennel", "fern", "feverfew", "filbert", "foxglove",
    "foxtail", "freesia", "gardenia", "garlic", "gentian", "geranium", "ginger", "ginkgo", "goldenrod", "gorse",
    "gourd", "guava", "harebell", "hawthorn", "hazelnut", "heather", "hellebore", "hibiscus", "hickory", "holly",
    "hollyhock", "hornbeam", "horsetail", "hosta", "hyacinth", "hyssop", "ironwood", "ivy", "jacaranda", "jonquil",
    "juniper", "kale", "kapok", "kelp", "kohlrabi", "kumquat", "larch", "larkspur", "laurel", "leek",
    "lentil", "lettuce", "lichen", "lilac", "lily", "linden", "lobelia", "loquat", "lotus", "lovage",
    "lupin", "lychee", "magnolia", "mallow", "mango", "mangrove", "manuka", "maple", "marigold", "marjoram",
    "medlar", "mesquite", "millet", "mimosa", "mizuna", "moss", "mulberry", "mustard", "myrtle", "nectarine",
    "nettle", "nutmeg", "oak", "okra", "oleander", "orchid", "oregano", "papaya", "paprika", "parsley",
    "parsnip", "pawpaw", "pecan", "peony", "perilla", "persimmon", "petunia", "phlox", "pistachio", "plantain",
    "plumeria", "pomelo", "poplar", "poppy", "primrose", "protea", "pumpkin", "quince", "quinoa", "radish",
    "redwood", "rhubarb", "rosehip", "rosemary", "rowan", "rutabaga", "saffron", "salsify", "samphire", "sassafras",
    "satsuma", "savory", "scallion", "sedge", "sequoia", "sesame", "shallot", "shiso", "snowdrop", "sorghum",
    "sorrel", "speedwell", "spinach", "stevia", "sumac", "sundew", "sunflower", "sycamore", "tamarack", "tamarind",
    "tangelo", "tansy", "taro", "tarragon", "tatsoi", "tayberry", "teak", "teasel", "thistle", "thyme",
    "timothy", "tomato", "trefoil", "trillium", "tulip", "turmeric", "turnip", "valerian", "verbena", "veronica",
    "vetch", "violet", "walnut", "wasabi", "willow", "wisteria", "woodruff", "yam", "yarrow", "yew",
    "yucca", "yuzu", "zinnia", "zucchini",
];

const PAIRS: usize = WORDS.len() * WORDS.len();

fn fnv1a(text: &str) -> u32 {
    text.bytes().fold(0x811c_9dc5, |hash, byte| (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193))
}

fn pair_at(at: usize, lap: usize) -> Option<String> {
    let (first, second) = (WORDS[at / WORDS.len()], WORDS[at % WORDS.len()]);
    match (first == second, lap) {
        (true, _) => None,
        (false, 1) => Some(format!("{first}-{second}")),
        (false, _) => Some(format!("{first}-{second}-{lap}")),
    }
}

/// One plant word, the first from the id's own that `taken` does not hold; once every single word is,
/// two different words; once every pair is, `-2`, `-3`, …
pub(crate) fn mint(id: &SessionId, taken: &BTreeSet<String>) -> String {
    let hash = fnv1a(id.as_str()) as usize;
    let single = (0..WORDS.len()).map(|step| WORDS[(hash % WORDS.len() + step) % WORDS.len()].to_owned());
    let pairs = (1..).flat_map(|lap| (0..PAIRS).filter_map(move |step| pair_at((hash % PAIRS + step) % PAIRS, lap)));
    single.chain(pairs).find(|callsign| !taken.contains(callsign)).unwrap_or_default()
}

/// Why `callsign` cannot be a session's name, if it cannot.
pub(crate) fn refused(callsign: &str) -> Option<&'static str> {
    match callsign {
        "" => Some("a callsign is not empty"),
        _ if callsign.starts_with("s-") => Some("a callsign never starts with s-, which only a session id does"),
        _ if callsign.chars().any(|c| c.is_whitespace() || c.is_control()) => Some("a callsign holds no spaces or control characters"),
        _ => None,
    }
}
