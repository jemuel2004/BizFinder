/**
 * Weekly OpenStreetMap exports for the Philippines by the Humanitarian
 * OpenStreetMap Team (HOT), published on HDX under the ODbL. Used by
 * `npm run data:osm` and offered as one-click imports in the admin console.
 */
export const HOT_DATASETS = [
  { key: "points_of_interest", label: "Points of interest", core: true, description: "Shops, restaurants, schools, hospitals, banks, government offices, hotels and other amenities (about 300,000 named places)." },
  { key: "airports", label: "Airports", core: true, description: "Airports, airstrips and heliports." },
  { key: "sea_ports", label: "Ports and ferry terminals", core: true, description: "Seaports, ferry terminals and harbours." },
  { key: "cultural_places", label: "Cultural places", core: true, description: "Heritage sites, monuments, museums and places of worship." },
  { key: "health_facilities", label: "Health facilities", core: false, description: "Hospitals, clinics, pharmacies and health posts, including healthcare=* tags." },
  { key: "education_facilities", label: "Education facilities", core: false, description: "Schools, colleges, universities and kindergartens." },
  { key: "financial_services", label: "Financial services", core: false, description: "Banks, ATMs, money transfer and exchange." },
] as const;

export const hotUrl = (key: string) => `https://production-raw-data-api.s3.amazonaws.com/ISO3/PHL/${key}/hotosm_phl_${key}_osm_geojson.zip`;
