
/***************************************************************
 SCRIPT 2: HISTORICAL VEGETATION AND CROPPING-SYSTEM EVIDENCE
 Project: gen-lang-client-0910275153
 Study: Six selected farms in Kilombero, 2021–2025

 Outputs:
 1. Monthly vegetation and radar profile CSV
 2. Monthly NDVI chart for each farm

 IMPORTANT:
 Vegetation indices are indicators, not crop identification.
****************************************************************/

// -------------------------------------------------------------
// 1. PROJECT AND PERIOD
// -------------------------------------------------------------

var PROJECT = 'gen-lang-client-0910275153';
var ROOT = 'projects/' + PROJECT + '/assets/';

var currentYear = new Date().getFullYear();
var firstYear = currentYear - 5;
var lastYear = currentYear - 1;

// Include January of the year after the final study year.
// This supports the Vuli season that crosses the year boundary.
var startDate = firstYear + '-01-01';
var endDate = (lastYear + 1) + '-02-01';

print('Study period', startDate + ' to ' + endDate);

// -------------------------------------------------------------
// 2. FARM DEFINITIONS
// -------------------------------------------------------------

var farms = [
  {id: 'CHITA_01', name: 'Chita Farm 01', ward: 'Chita'},
  {id: 'CHITA_02', name: 'Chita Farm 02', ward: 'Chita'},
  {id: 'KIDATU_FARM', name: 'Kidatu Farm', ward: 'Kidatu'},
  {id: 'SUGAR_PLANTATION', name: 'Kilombero Sugar Plantation',
   ward: 'Kidatu'},
  {id: 'ISANGO_COCOA_FARM', name: 'Isango Cocoa Farm',
   ward: 'Mngeta'},
  {id: 'KILOMBERO_PLANTATIONS_LTD',
   name: 'Kilombero Plantations LTD', ward: 'Mngeta'}
];

farms = farms.map(function(f) {
  f.fc = ee.FeatureCollection(ROOT + f.id);
  f.geometry = f.fc.geometry();
  return f;
});

var allFarms = ee.FeatureCollection(
  farms.map(function(f) {
    return ee.Feature(f.geometry, {
      farm_id: f.id,
      farm_name: f.name,
      ward_name: f.ward
    });
  })
);

Map.centerObject(allFarms, 10);
Map.addLayer(allFarms, {color: 'yellow'}, 'Study farms');

// -------------------------------------------------------------
// 3. SENTINEL-2 CLOUD MASK AND INDICES
// -------------------------------------------------------------

function prepareS2(image) {

  var scl = image.select('SCL');

  // Remove saturated pixels, cloud shadows, clouds and snow.
  var mask = scl.neq(1)
    .and(scl.neq(3))
    .and(scl.neq(8))
    .and(scl.neq(9))
    .and(scl.neq(10))
    .and(scl.neq(11));

  var scaled = image.updateMask(mask)
    .select(
      ['B2', 'B4', 'B8', 'B11'],
      ['BLUE', 'RED', 'NIR', 'SWIR']
    )
    .multiply(0.0001);

  var ndvi = scaled.normalizedDifference(
    ['NIR', 'RED']
  ).rename('NDVI');

  var ndmi = scaled.normalizedDifference(
    ['NIR', 'SWIR']
  ).rename('NDMI');

  var evi = scaled.expression(
    '2.5 * ((NIR - RED) / (NIR + 6 * RED - 7.5 * BLUE + 1))',
    {
      NIR: scaled.select('NIR'),
      RED: scaled.select('RED'),
      BLUE: scaled.select('BLUE')
    }
  ).rename('EVI');

  return ee.Image.cat([ndvi, ndmi, evi])
    .copyProperties(image, ['system:time_start', 'system:index']);
}

var s2 = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(allFarms.geometry())
  .filterDate(startDate, endDate)
  .map(prepareS2);

// -------------------------------------------------------------
// 4. SENTINEL-1 RADAR DATA
// -------------------------------------------------------------

var s1 = ee.ImageCollection('COPERNICUS/S1_GRD')
  .filterBounds(allFarms.geometry())
  .filterDate(startDate, endDate)
  .filter(ee.Filter.eq('instrumentMode', 'IW'))
  .filter(ee.Filter.listContains(
    'transmitterReceiverPolarisation', 'VV'
  ))
  .filter(ee.Filter.listContains(
    'transmitterReceiverPolarisation', 'VH'
  ))
  .select(['VV', 'VH']);

print('Sentinel-2 image count', s2.size());
print('Sentinel-1 image count', s1.size());

// -------------------------------------------------------------
// 5. CREATE MONTH START DATES
// -------------------------------------------------------------

var monthStarts = [];
var cursor = new Date(Date.UTC(firstYear, 0, 1));
var stop = new Date(Date.UTC(lastYear + 1, 1, 1));

while (cursor < stop) {
  monthStarts.push(new Date(cursor.getTime()).toISOString().slice(0, 10));
  cursor.setUTCMonth(cursor.getUTCMonth() + 1);
}

// -------------------------------------------------------------
// 6. MONTHLY PROFILE FOR EACH FARM
// -------------------------------------------------------------

var monthlyResults = ee.FeatureCollection([]);

monthStarts.forEach(function(monthString) {

  var monthStart = ee.Date(monthString);
  var monthEnd = monthStart.advance(1, 'month');

  var s2Month = s2.filterDate(monthStart, monthEnd);
  var s1Month = s1.filterDate(monthStart, monthEnd);

  var s2Image = s2Month.median();
  var s1Image = s1Month.median();

  farms.forEach(function(farm) {

    var s2Count = s2Month.size();

    var s2Stats = ee.Dictionary(
      ee.Algorithms.If(
        s2Count.gt(0),
        s2Image.reduceRegion({
          reducer: ee.Reducer.median(),
          geometry: farm.geometry,
          scale: 10,
          maxPixels: 1e9,
          bestEffort: true
        }),
        ee.Dictionary({})
      )
    );

    var validPixels = ee.Algorithms.If(
      s2Count.gt(0),
      s2Image.select('NDVI').reduceRegion({
        reducer: ee.Reducer.count(),
        geometry: farm.geometry,
        scale: 10,
        maxPixels: 1e9,
        bestEffort: true
      }).get('NDVI'),
      null
    );

    var s1Stats = ee.Dictionary(
      ee.Algorithms.If(
        s1Month.size().gt(0),
        s1Image.reduceRegion({
          reducer: ee.Reducer.median(),
          geometry: farm.geometry,
          scale: 10,
          maxPixels: 1e9,
          bestEffort: true
        }),
        ee.Dictionary({})
      )
    );

    var feature = ee.Feature(null, {
      farm_id: farm.id,
      farm_name: farm.name,
      ward_name: farm.ward,

      month: monthString,
      year: monthStart.get('year'),
      month_number: monthStart.get('month'),

      sentinel2_scenes: s2Count,
      sentinel1_scenes: s1Month.size(),

      valid_sentinel2_pixels: validPixels,

      NDVI_median: s2Stats.get('NDVI'),
      EVI_median: s2Stats.get('EVI'),
      NDMI_median: s2Stats.get('NDMI'),

      Sentinel1_VV_median_dB: s1Stats.get('VV'),
      Sentinel1_VH_median_dB: s1Stats.get('VH'),

      interpretation:
        'Remote-sensing indicators only; not crop identification',

      crop_species: 'UNKNOWN',
      irrigation_status: 'UNKNOWN',
      intercropping_status: 'UNKNOWN',
      management_status: 'UNKNOWN'
    });

    monthlyResults = monthlyResults.merge(
      ee.FeatureCollection([feature])
    );
  });
});

// -------------------------------------------------------------
// 7. DISPLAY MONTHLY NDVI CHARTS
// -------------------------------------------------------------

print('Monthly farm vegetation profiles', monthlyResults);

farms.forEach(function(farm) {

  var farmProfile = monthlyResults
    .filter(ee.Filter.eq('farm_id', farm.id))
    .filter(ee.Filter.notNull(['NDVI_median']))
    .sort('month');

  print(
    'Monthly NDVI profile: ' + farm.name,
    ui.Chart.feature.byFeature(
      farmProfile,
      'month',
      ['NDVI_median']
    ).setChartType('LineChart').setOptions({
      title: farm.name + ' - Monthly NDVI profile',
      hAxis: {
        title: 'Month',
        slantedText: true,
        slantedTextAngle: 60
      },
      vAxis: {title: 'Median NDVI'},
      lineWidth: 2,
      pointSize: 3
    })
  );
});

// -------------------------------------------------------------
// 8. EXPORT MONTHLY EVIDENCE TABLE
// -------------------------------------------------------------

Export.table.toDrive({
  collection: monthlyResults,
  description: 'Kilombero_Monthly_Cropping_Evidence_2021_2025',
  folder: 'Kilombero_GEE_Results',
  fileFormat: 'CSV'
});

// -------------------------------------------------------------
// 9. OPTIONAL HISTORICAL IMAGE DISPLAY
// -------------------------------------------------------------

var exampleDate = ee.Date.fromYMD(lastYear, 4, 1);

var exampleImage = s2
  .filterDate(exampleDate, exampleDate.advance(1, 'month'))
  .median();

Map.addLayer(
  exampleImage.select('NDVI'),
  {
    min: 0,
    max: 0.85,
    palette: ['brown', 'yellow', 'green']
  },
  'Example historical NDVI - April ' + lastYear
);
