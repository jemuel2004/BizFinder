/**
 * Default BizFinder taxonomy: 16 categories, their subcategories, and the
 * OpenStreetMap tag rules that classify imported records. The seed copies it
 * into the database, where administrators can rename, recolor, add rules and
 * re-order without code changes. `tags` use `key=value`; `key=*` matches any
 * value of that key and is only tried after every exact rule.
 */
export type SubcategorySeed = { slug: string; name: string; tags?: string[]; synonyms?: string[] };
export type CategorySeed = {
  slug: string;
  name: string;
  short: string;
  description: string;
  color: string;
  icon: string;
  subs: SubcategorySeed[];
};

export const TAXONOMY: CategorySeed[] = [
  {
    slug: "food", name: "Food & Dining", short: "Food", color: "#F76707", icon: "utensils",
    description: "Restaurants, fast food, cafés, bars and bakeries.",
    subs: [
      { slug: "restaurant", name: "Restaurant", tags: ["amenity=restaurant"], synonyms: ["restaurants", "resto", "eatery", "carinderia", "kainan", "grill", "diner"] },
      { slug: "fast-food", name: "Fast Food", tags: ["amenity=fast_food"], synonyms: ["fastfood", "fast food chain", "burger"] },
      { slug: "cafe", name: "Café & Coffee Shop", tags: ["amenity=cafe", "shop=coffee", "shop=tea"], synonyms: ["coffee shop", "coffee", "cafe", "milk tea", "tea shop"] },
      { slug: "bar", name: "Bar & Nightlife", tags: ["amenity=bar", "amenity=pub", "amenity=biergarten", "amenity=nightclub"], synonyms: ["pub", "nightclub", "club", "videoke bar", "ktv"] },
      { slug: "bakery", name: "Bakery & Pastry", tags: ["shop=bakery", "shop=pastry", "shop=confectionery", "shop=chocolate"], synonyms: ["bakeshop", "panaderia", "cake shop", "bake shop"] },
      { slug: "food-court", name: "Food Court", tags: ["amenity=food_court"], synonyms: ["food park", "food hall"] },
      { slug: "desserts", name: "Ice Cream & Desserts", tags: ["amenity=ice_cream", "shop=ice_cream"], synonyms: ["ice cream", "dessert", "halo-halo"] },
    ],
  },
  {
    slug: "shopping", name: "Shopping & Retail", short: "Shopping", color: "#D6336C", icon: "shopping-bag",
    description: "Malls, supermarkets, public markets and stores.",
    subs: [
      { slug: "mall", name: "Shopping Mall & Department Store", tags: ["shop=mall", "shop=department_store"], synonyms: ["mall", "shopping center", "shopping centre", "department store", "shopping mall"] },
      { slug: "supermarket", name: "Supermarket & Grocery", tags: ["shop=supermarket", "shop=grocery", "shop=greengrocer", "shop=wholesale"], synonyms: ["grocery", "supermarket", "groceries", "hypermarket"] },
      { slug: "convenience", name: "Convenience & Sari-sari Store", tags: ["shop=convenience", "shop=variety_store", "shop=general", "shop=kiosk"], synonyms: ["sari-sari", "sari sari store", "convenience store", "mini mart", "minimart"] },
      { slug: "market", name: "Public Market", tags: ["amenity=marketplace"], synonyms: ["palengke", "wet market", "market", "public market"] },
      { slug: "food-store", name: "Food & Beverage Store", tags: ["shop=butcher", "shop=seafood", "shop=beverages", "shop=water", "shop=rice", "shop=alcohol", "shop=wine", "shop=deli", "shop=frozen_food", "shop=dairy", "shop=farm"], synonyms: ["water refilling station", "rice store", "meat shop"] },
      { slug: "hardware", name: "Hardware & Home", tags: ["shop=hardware", "shop=doityourself", "shop=paint", "shop=furniture", "shop=appliance", "shop=houseware", "shop=trade", "shop=electrical", "shop=lighting", "shop=kitchen", "shop=interior_decoration", "shop=bathroom_furnishing", "shop=glaziery"], synonyms: ["hardware store", "construction supply", "furniture"] },
      { slug: "fashion", name: "Clothing & Fashion", tags: ["shop=clothes", "shop=shoes", "shop=bag", "shop=jewelry", "shop=boutique", "shop=fashion_accessories", "shop=watches", "shop=fabric"], synonyms: ["clothing", "apparel", "boutique", "ukay-ukay", "shoes"] },
      { slug: "electronics", name: "Electronics & Gadgets", tags: ["shop=electronics", "shop=mobile_phone", "shop=computer", "shop=telecommunication", "shop=hifi"], synonyms: ["cellphone shop", "gadget store", "computer store", "electronics"] },
      { slug: "books", name: "Books, School & Office Supplies", tags: ["shop=books", "shop=stationery"], synonyms: ["bookstore", "school supplies"] },
      { slug: "beauty-store", name: "Beauty & Personal Care Store", tags: ["shop=cosmetics", "shop=perfumery", "shop=chemist_beauty"] },
      { slug: "specialty", name: "Specialty Store", tags: ["shop=*"], synonyms: ["store", "shop", "retail", "retailer"] },
    ],
  },
  {
    slug: "health", name: "Health & Medical", short: "Health", color: "#E03131", icon: "heart-pulse",
    description: "Hospitals, clinics, health centers and pharmacies.",
    subs: [
      { slug: "hospital", name: "Hospital", tags: ["amenity=hospital", "healthcare=hospital"], synonyms: ["hospital", "medical center", "medical centre", "infirmary"] },
      { slug: "clinic", name: "Clinic & Doctor", tags: ["amenity=clinic", "healthcare=clinic", "amenity=doctors", "healthcare=doctor", "healthcare=centre"], synonyms: ["clinic", "doctor", "medical clinic", "polyclinic", "diagnostic center"] },
      { slug: "health-center", name: "Health Center & Barangay Health Station", tags: ["amenity=health_post", "healthcare=health_post"], synonyms: ["rural health unit", "rhu", "bhs", "barangay health station", "health center", "health centre", "health station"] },
      { slug: "pharmacy", name: "Pharmacy & Drugstore", tags: ["amenity=pharmacy", "healthcare=pharmacy", "shop=chemist", "shop=medical_supply"], synonyms: ["drugstore", "botika", "pharmacy", "drug store"] },
      { slug: "dentist", name: "Dental Clinic", tags: ["amenity=dentist", "healthcare=dentist"], synonyms: ["dentist", "dental clinic", "dental"] },
      { slug: "laboratory", name: "Laboratory & Diagnostics", tags: ["healthcare=laboratory", "healthcare=blood_donation", "healthcare=sample_collection", "healthcare=blood_bank"], synonyms: ["laboratory", "diagnostics", "x-ray"] },
      { slug: "maternity", name: "Birthing & Maternity", tags: ["healthcare=birthing_center", "healthcare=midwife"], synonyms: ["lying-in", "birthing home", "lying in clinic"] },
      { slug: "optical", name: "Optical Shop", tags: ["shop=optician", "healthcare=optometrist"], synonyms: ["optical", "optician", "eye clinic"] },
      { slug: "veterinary", name: "Veterinary Clinic", tags: ["amenity=veterinary"], synonyms: ["vet", "veterinary", "animal clinic", "animal hospital"] },
      { slug: "other-health", name: "Other Health Service", tags: ["healthcare=*"] },
    ],
  },
  {
    slug: "education", name: "Education", short: "Education", color: "#1C7ED6", icon: "graduation-cap",
    description: "Schools, colleges, universities, training centers and libraries.",
    subs: [
      { slug: "school", name: "School", tags: ["amenity=school"], synonyms: ["school", "elementary school", "high school", "national high school", "paaralan", "integrated school"] },
      { slug: "college", name: "College", tags: ["amenity=college"], synonyms: ["college", "community college"] },
      { slug: "university", name: "University", tags: ["amenity=university"], synonyms: ["university", "state university"] },
      { slug: "preschool", name: "Preschool & Day Care", tags: ["amenity=kindergarten", "amenity=childcare"], synonyms: ["day care", "daycare", "child development center", "kindergarten", "preschool"] },
      { slug: "training", name: "Training & Review Center", tags: ["amenity=training", "amenity=driving_school", "amenity=language_school", "amenity=music_school", "amenity=prep_school", "amenity=dancing_school"], synonyms: ["training center", "review center", "driving school", "tutorial center", "tesda"] },
      { slug: "library", name: "Library", tags: ["amenity=library"], synonyms: ["library", "public library"] },
      { slug: "research", name: "Research Institute", tags: ["amenity=research_institute"] },
    ],
  },
  {
    slug: "government", name: "Government Offices", short: "Government", color: "#4263EB", icon: "landmark",
    description: "City, municipal and barangay halls, agencies, courts and post offices.",
    subs: [
      { slug: "town-hall", name: "City, Municipal & Barangay Hall", tags: ["amenity=townhall"], synonyms: ["city hall", "municipal hall", "barangay hall", "town hall", "capitol", "provincial capitol"] },
      { slug: "government-office", name: "Government Agency Office", tags: ["office=government", "government=*", "amenity=public_building"], synonyms: ["government office", "agency", "government agency", "national government office"] },
      { slug: "courthouse", name: "Court", tags: ["amenity=courthouse"], synonyms: ["court", "hall of justice", "regional trial court"] },
      { slug: "post-office", name: "Post Office", tags: ["amenity=post_office"], synonyms: ["post office", "phlpost"] },
      { slug: "embassy", name: "Embassy & Consulate", tags: ["office=diplomatic", "amenity=embassy", "diplomatic=*"], synonyms: ["embassy", "consulate"] },
      { slug: "correctional", name: "Jail & Correctional Facility", tags: ["amenity=prison"], synonyms: ["jail", "prison", "bjmp"] },
    ],
  },
  {
    slug: "safety", name: "Police, Fire & Emergency", short: "Safety", color: "#A61E4D", icon: "shield",
    description: "Police and fire stations, rescue and disaster response.",
    subs: [
      { slug: "police", name: "Police Station", tags: ["amenity=police"], synonyms: ["police", "police station", "pnp", "police precinct", "police outpost"] },
      { slug: "fire-station", name: "Fire Station", tags: ["amenity=fire_station"], synonyms: ["fire station", "bfp", "fire department"] },
      { slug: "emergency", name: "Rescue & Disaster Response", tags: ["emergency=ambulance_station", "emergency=disaster_response", "emergency=water_rescue", "amenity=ranger_station", "emergency=mountain_rescue", "emergency=lifeguard_base"], synonyms: ["rescue", "mdrrmo", "cdrrmo", "drrmo", "emergency response", "coast guard"] },
      { slug: "evacuation", name: "Evacuation Center", tags: ["emergency=assembly_point", "social_facility=shelter"], synonyms: ["evacuation center", "evacuation centre"] },
    ],
  },
  {
    slug: "finance", name: "Banks & Finance", short: "Finance", color: "#E0A800", icon: "banknote",
    description: "Banks, ATMs, remittance centers and pawnshops.",
    subs: [
      { slug: "bank", name: "Bank", tags: ["amenity=bank"], synonyms: ["bank", "rural bank", "savings bank"] },
      { slug: "atm", name: "ATM", tags: ["amenity=atm"], synonyms: ["atm", "automated teller machine"] },
      { slug: "remittance", name: "Remittance & Payment Center", tags: ["amenity=money_transfer", "amenity=payment_centre", "amenity=bureau_de_change"], synonyms: ["remittance", "padala", "money transfer", "bills payment", "money changer", "forex"] },
      { slug: "pawnshop", name: "Pawnshop & Lending", tags: ["shop=pawnbroker", "shop=money_lender"], synonyms: ["pawnshop", "pawnshops", "sanglaan", "lending", "lending company"] },
      { slug: "insurance", name: "Insurance & Financial Services", tags: ["office=insurance", "office=financial", "office=financial_advisor"], synonyms: ["insurance", "cooperative"] },
    ],
  },
  {
    slug: "lodging", name: "Hotels & Lodging", short: "Lodging", color: "#AE3EC9", icon: "bed-double",
    description: "Hotels, resorts, inns, hostels and campsites.",
    subs: [
      { slug: "hotel", name: "Hotel", tags: ["tourism=hotel"], synonyms: ["hotel", "hotels"] },
      { slug: "resort", name: "Resort", tags: ["leisure=resort", "tourism=resort", "leisure=beach_resort"], synonyms: ["resort", "beach resort"] },
      { slug: "guest-house", name: "Inn, Pension & Guest House", tags: ["tourism=guest_house", "tourism=motel", "tourism=chalet"], synonyms: ["inn", "pension", "pension house", "lodge", "lodging house", "motel", "guest house", "homestay", "bed and breakfast"] },
      { slug: "hostel", name: "Hostel", tags: ["tourism=hostel"], synonyms: ["hostel", "dormitory", "dorm"] },
      { slug: "apartment", name: "Apartment & Serviced Residence", tags: ["tourism=apartment"], synonyms: ["apartelle", "serviced apartment", "condotel"] },
      { slug: "campsite", name: "Campsite", tags: ["tourism=camp_site", "tourism=caravan_site"], synonyms: ["campsite", "camping"] },
    ],
  },
  {
    slug: "tourism", name: "Tourism & Culture", short: "Tourism", color: "#7048E8", icon: "camera",
    description: "Attractions, museums, heritage sites, viewpoints and entertainment.",
    subs: [
      { slug: "attraction", name: "Tourist Attraction", tags: ["tourism=attraction", "tourism=theme_park", "tourism=zoo", "tourism=aquarium", "tourism=yes"], synonyms: ["tourist spot", "attraction", "tourist attraction", "theme park", "zoo"] },
      { slug: "museum", name: "Museum & Gallery", tags: ["tourism=museum", "tourism=gallery", "amenity=arts_centre"], synonyms: ["museum", "gallery", "art gallery"] },
      { slug: "heritage", name: "Heritage Site & Monument", tags: ["historic=*"], synonyms: ["heritage site", "historical site", "monument", "shrine", "landmark", "ruins"] },
      { slug: "viewpoint", name: "Viewpoint", tags: ["tourism=viewpoint"], synonyms: ["viewpoint", "view deck", "viewing deck"] },
      { slug: "public-art", name: "Public Art", tags: ["tourism=artwork"] },
      { slug: "tourist-info", name: "Tourist Information", tags: ["tourism=information"], synonyms: ["tourism office", "tourist information"] },
      { slug: "entertainment", name: "Cinema, Theater & Entertainment", tags: ["amenity=cinema", "amenity=theatre", "amenity=casino", "leisure=amusement_arcade", "leisure=bowling_alley"], synonyms: ["cinema", "movie theater", "theater", "theatre", "casino"] },
      { slug: "dive-center", name: "Dive Center", tags: ["amenity=dive_centre", "shop=scuba_diving"], synonyms: ["dive shop", "dive center", "diving"] },
      { slug: "lighthouse", name: "Lighthouse", tags: ["man_made=lighthouse"] },
    ],
  },
  {
    slug: "transport", name: "Transport & Terminals", short: "Transport", color: "#1098AD", icon: "bus",
    description: "Airports, seaports, bus and rail stations, and transport stands.",
    subs: [
      { slug: "airport", name: "Airport", tags: ["aeroway=aerodrome", "aeroway=terminal", "aeroway=heliport", "aeroway=airstrip"], synonyms: ["airport", "airfield", "airstrip"] },
      { slug: "seaport", name: "Seaport & Ferry Terminal", tags: ["amenity=ferry_terminal", "harbour=*", "landuse=port", "industrial=port", "man_made=pier"], synonyms: ["seaport", "port", "pier", "wharf", "ferry terminal", "harbor", "harbour"] },
      { slug: "bus-terminal", name: "Bus & Jeepney Terminal", tags: ["amenity=bus_station"], synonyms: ["bus terminal", "bus station", "jeepney terminal", "van terminal", "integrated terminal"] },
      { slug: "rail-station", name: "Train & Rail Station", tags: ["railway=station", "railway=halt"], synonyms: ["train station", "lrt station", "mrt station", "rail station", "pnr station"] },
      { slug: "transit-station", name: "Transit Station", tags: ["public_transport=station"] },
      { slug: "taxi", name: "Taxi & Tricycle Stand", tags: ["amenity=taxi"], synonyms: ["taxi stand", "tricycle terminal", "toda"] },
      { slug: "parking", name: "Parking", tags: ["amenity=parking", "amenity=motorcycle_parking", "amenity=bicycle_parking"], synonyms: ["parking", "parking lot"] },
      { slug: "rental", name: "Vehicle Rental", tags: ["amenity=car_rental", "amenity=bicycle_rental", "amenity=boat_rental", "shop=car_rental"], synonyms: ["car rental", "rent a car"] },
    ],
  },
  {
    slug: "automotive", name: "Automotive & Fuel", short: "Automotive", color: "#5C6B8A", icon: "fuel",
    description: "Gas stations, EV charging, repair shops, dealers and parts.",
    subs: [
      { slug: "fuel", name: "Gas Station", tags: ["amenity=fuel", "shop=gas"], synonyms: ["gas station", "gasoline station", "petrol station", "fuel station", "lpg"] },
      { slug: "ev-charging", name: "EV Charging", tags: ["amenity=charging_station"], synonyms: ["charging station", "ev charging"] },
      { slug: "auto-repair", name: "Auto Repair & Vulcanizing", tags: ["shop=car_repair", "shop=tyres", "shop=motorcycle_repair", "craft=car_repair"], synonyms: ["vulcanizing", "talyer", "auto repair", "motor shop", "auto shop", "tire shop"] },
      { slug: "car-wash", name: "Car Wash", tags: ["amenity=car_wash"], synonyms: ["car wash", "carwash"] },
      { slug: "dealer", name: "Car & Motorcycle Dealer", tags: ["shop=car", "shop=motorcycle", "shop=bicycle"], synonyms: ["car dealer", "motorcycle dealer", "dealership", "bike shop"] },
      { slug: "parts", name: "Auto & Motorcycle Parts", tags: ["shop=car_parts", "shop=motorcycle_parts"], synonyms: ["auto parts", "motor parts", "spare parts"] },
    ],
  },
  {
    slug: "recreation", name: "Parks & Recreation", short: "Recreation", color: "#37B24D", icon: "trees",
    description: "Parks, plazas, sports facilities, beaches and nature spots.",
    subs: [
      { slug: "park", name: "Park & Plaza", tags: ["leisure=park", "leisure=garden", "place=square"], synonyms: ["park", "plaza", "garden", "public park"] },
      { slug: "playground", name: "Playground", tags: ["leisure=playground"] },
      { slug: "sports", name: "Sports & Fitness", tags: ["leisure=sports_centre", "leisure=stadium", "leisure=pitch", "leisure=fitness_centre", "leisure=swimming_pool", "leisure=golf_course", "leisure=track", "leisure=sports_hall", "sport=*"], synonyms: ["gym", "fitness center", "covered court", "basketball court", "stadium", "sports complex", "swimming pool"] },
      { slug: "beach", name: "Beach", tags: ["natural=beach"], synonyms: ["beach"] },
      { slug: "nature", name: "Nature & Protected Area", tags: ["leisure=nature_reserve", "boundary=protected_area", "natural=waterfall", "waterway=waterfall", "natural=cave_entrance", "natural=hot_spring", "natural=spring", "natural=peak"], synonyms: ["falls", "waterfall", "cave", "hot spring", "mountain", "protected area", "eco park"] },
      { slug: "recreation-other", name: "Recreation", tags: ["leisure=*"] },
    ],
  },
  {
    slug: "worship", name: "Places of Worship", short: "Worship", color: "#8B5A2B", icon: "church",
    description: "Churches, chapels, mosques and other places of worship.",
    subs: [
      { slug: "church", name: "Church & Chapel", tags: ["religion=christian"], synonyms: ["church", "chapel", "parish", "cathedral", "basilica", "kingdom hall"] },
      { slug: "mosque", name: "Mosque", tags: ["religion=muslim"], synonyms: ["mosque", "masjid"] },
      { slug: "worship-other", name: "Other Place of Worship", tags: ["amenity=place_of_worship"], synonyms: ["temple", "place of worship"] },
    ],
  },
  {
    slug: "services", name: "Business & Services", short: "Services", color: "#0CA678", icon: "briefcase",
    description: "Salons, laundries, offices, printing, repair and other services.",
    subs: [
      { slug: "beauty", name: "Salon, Spa & Wellness", tags: ["shop=hairdresser", "shop=beauty", "shop=massage", "amenity=spa", "leisure=spa", "shop=tattoo"], synonyms: ["salon", "barbershop", "barber", "spa", "massage", "parlor", "nail salon"] },
      { slug: "laundry", name: "Laundry", tags: ["shop=laundry", "shop=dry_cleaning", "amenity=laundry"], synonyms: ["laundry", "laundromat", "laundry shop"] },
      { slug: "printing", name: "Printing & Photo", tags: ["shop=copyshop", "shop=printing", "shop=photo", "craft=printer"], synonyms: ["printing", "photocopy", "xerox", "print shop"] },
      { slug: "internet-cafe", name: "Internet Café", tags: ["amenity=internet_cafe"], synonyms: ["internet cafe", "computer shop", "pisonet"] },
      { slug: "office", name: "Office & Company", tags: ["office=*"], synonyms: ["office", "company", "corporate office", "business"] },
      { slug: "travel-agency", name: "Travel Agency", tags: ["shop=travel_agency", "office=travel_agent", "shop=ticket"], synonyms: ["travel agency", "ticketing"] },
      { slug: "funeral", name: "Funeral Service", tags: ["shop=funeral_directors", "amenity=funeral_hall", "amenity=crematorium"], synonyms: ["funeral", "funeral parlor", "funeral home", "memorial chapel"] },
      { slug: "pet-services", name: "Pet Shop & Grooming", tags: ["shop=pet", "shop=pet_grooming"], synonyms: ["pet shop", "pet grooming"] },
      { slug: "events", name: "Events Place", tags: ["amenity=events_venue", "amenity=conference_centre", "amenity=exhibition_centre"], synonyms: ["events place", "function hall", "convention center", "events venue"] },
      { slug: "industrial", name: "Factory & Industrial", tags: ["man_made=works", "landuse=industrial"], synonyms: ["factory", "plant", "warehouse"] },
      { slug: "trades", name: "Repair & Trades", tags: ["shop=repair", "craft=*", "shop=electronics_repair", "shop=tailor", "amenity=studio"], synonyms: ["repair shop", "tailor", "workshop", "studio"] },
    ],
  },
  {
    slug: "community", name: "Public & Community Facilities", short: "Community", color: "#748FFC", icon: "users",
    description: "Community centers, social services, utilities and other public facilities.",
    subs: [
      { slug: "community-center", name: "Community Center", tags: ["amenity=community_centre", "amenity=social_centre"], synonyms: ["community center", "multi-purpose hall", "multipurpose hall", "covered gym"] },
      { slug: "social-services", name: "Social Services", tags: ["amenity=social_facility", "office=ngo", "office=charity", "amenity=shelter_home"], synonyms: ["dswd", "social welfare", "orphanage", "home for the aged", "ngo"] },
      { slug: "utilities", name: "Water, Power & Utilities", tags: ["man_made=water_works", "man_made=water_tower", "man_made=wastewater_plant", "power=plant", "power=substation", "amenity=water_point", "man_made=reservoir_covered", "office=water_utility", "office=energy_supplier"], synonyms: ["water district", "electric cooperative", "power plant"] },
      { slug: "recycling", name: "Recycling & Waste", tags: ["amenity=recycling", "amenity=waste_transfer_station", "landuse=landfill"], synonyms: ["junk shop", "materials recovery facility", "mrf"] },
      { slug: "public-toilet", name: "Public Toilet", tags: ["amenity=toilets"], synonyms: ["comfort room", "public toilet", "restroom"] },
      { slug: "waiting-shed", name: "Shelter & Waiting Shed", tags: ["amenity=shelter"], synonyms: ["waiting shed"] },
      { slug: "cemetery", name: "Cemetery", tags: ["landuse=cemetery", "amenity=grave_yard"], synonyms: ["cemetery", "memorial park"] },
    ],
  },
  {
    slug: "other", name: "Other Places", short: "Other", color: "#868E96", icon: "map-pin",
    description: "Places that don't fit the categories above yet.",
    subs: [
      { slug: "other", name: "Other Place", tags: ["amenity=*", "tourism=*"] },
    ],
  },
];

/** Tags that describe infrastructure or street furniture, not places people look for. */
export const EXCLUDED_TAGS = [
  "man_made=*", "aeroway=*", "railway=*", "natural=*", "landuse=*", "power=*", "waterway=*", "barrier=*", "highway=*",
  "amenity=bench", "amenity=waste_basket", "amenity=waste_disposal", "amenity=vending_machine", "amenity=parking_space",
  "amenity=parking_entrance", "amenity=telephone", "amenity=post_box", "amenity=clock", "amenity=grit_bin",
  "amenity=hunting_stand", "amenity=loading_dock", "amenity=drinking_water", "amenity=fountain", "amenity=bicycle_repair_station",
  "amenity=lounger", "amenity=table", "amenity=watering_place", "amenity=letter_box", "amenity=photo_booth",
  "public_transport=platform", "public_transport=stop_position", "public_transport=stop_area",
  "emergency=fire_hydrant", "emergency=fire_extinguisher", "emergency=defibrillator", "emergency=phone", "emergency=siren",
  "emergency=life_ring", "emergency=first_aid_kit", "emergency=suction_point", "emergency=access_point",
  "tourism=picnic_site", "leisure=picnic_table", "leisure=firepit", "leisure=slipway", "leisure=bleachers", "leisure=dance",
];

/**
 * Keys considered for classification, most specific first. A record is
 * classified by the first exact `key=value` rule along this list; only when
 * none matches are the `key=*` fallbacks tried in the same order.
 */
export const CLASSIFY_KEYS = [
  "amenity", "healthcare", "shop", "tourism", "leisure", "office", "emergency", "aeroway", "railway",
  "public_transport", "historic", "craft", "harbour", "government", "diplomatic", "social_facility",
  "man_made", "natural", "landuse", "industrial", "boundary", "power", "waterway", "place", "sport", "highway", "barrier",
];

/** OSM-style keys whose values are copied into a record's tags when present in an import. */
export const OSM_TAG_KEYS = new Set([
  ...CLASSIFY_KEYS, "religion", "denomination", "cuisine", "brand", "operator", "wheelchair", "internet_access", "beds", "rooms",
  "capacity", "level", "building", "isced:level", "school:type", "healthcare:speciality", "atm", "fee", "smoking", "outdoor_seating",
  "delivery", "takeaway", "payment:cash", "payment:gcash", "drive_through", "stars", "check_in", "check_out", "network", "ref",
]);

/** Gives each place of worship a subcategory from its religion tag or its name. */
export function worshipSubcategory(tags: Record<string, string>, name: string | null): "church" | "mosque" | "worship-other" {
  const religion = tags.religion?.toLowerCase();
  if (religion === "christian") return "church";
  if (religion === "muslim") return "mosque";
  const n = (name ?? "").toLowerCase();
  if (/\b(masjid|mosque|musalla|madrasah)\b/.test(n)) return "mosque";
  if (/\b(church|chapel|parish|cathedral|basilica|iglesia|kingdom hall|simbahan|kapilya|ministr|fellowship|christian|catholic|baptist|adventist|evangelical)\b/.test(n)) return "church";
  return "worship-other";
}
