
/**********************************************************************
 SENTINEL-2 LEVEL-2A SURFACE REFLECTANCE AND QUALITY ASSESSMENT

 Study area: Six selected farms, Kilombero District, Tanzania
 Study period: 2021-2025
 Dataset: COPERNICUS/S2_SR_HARMONIZED

 PROCESSING:
 1. Load Sentinel-2 Level-2A harmonized imagery.
 2. Apply SCL cloud, shadow and quality masking.
 3. Generate monthly median reflectance composites.
 4. Calculate source scene counts.
 5. Calculate valid observation counts per pixel.
 6. Calculate valid spatial coverage for each farm-month.
 7. Identify missing and poorly supported periods.
 8. Generate quality charts.
 9. Export quality tables to Google Drive.

 EXPECTED OUTPUT:
 360 farm-month records (6 farms x 5 years x 12 months).
**********************************************************************/


// ================================================================
// 1. STUDY PERIOD
// ================================================================

var START_YEAR = 2021;
var END_YEAR = 2025;

var STUDY_START = ee.Date.fromYMD(START_YEAR, 1, 1);
var STUDY_END = ee.Date.fromYMD(END_YEAR + 1, 1, 1);
// End date is exclusive in GEE filterDate().

var YEARS = [];

for (var y = START_YEAR; y <= END_YEAR; y++) {
  YEARS.push(y);
}

print('Study period:', START_YEAR + '-' + END_YEAR);
print('Start date:', STUDY_START.format('YYYY-MM-dd'));
print('Exclusive end date:', STUDY_END.format('YYYY-MM-dd'));


// ================================================================
// 2. LOAD STUDY AREA ASSETS
// ================================================================

var ASSET_ROOT =
  'projects/gen-lang-client-0910275153/assets/';

var farmDefinitions = [
  {
    name: 'Chita 01',
    ward: 'Chita',
    id: 'CHITA_01'
  },
  {
    name: 'Chita 02',
    ward: 'Chita',
    id: 'CHITA_02'
  },
  {
    name: 'Farm Kidatu Ward',
    ward: 'Kidatu',
    id: 'KIDATU_FARM'
  },
  {
    name: 'Kilombero Sugar Plantation',
    ward: 'Kidatu',
    id: 'SUGAR_PLANTATION'
  },
  {
    name: 'Isango Cocoa Farm',
    ward: 'Mngeta',
    id: 'ISANGO_COCOA_FARM'
  },
  {
    name: 'Kilombero Plantations LTD',
    ward: 'Mngeta',
    id: 'KILOMBERO_PLANTATIONS_LTD'
  }
];

// Load the farm FeatureCollections.
var farms = farmDefinitions.map(function(farm) {

  var fc = ee.FeatureCollection(
    ASSET_ROOT + farm.id
  );

  return {
    name: farm.name,
    ward: farm.ward,
    id: farm.id,
    fc: fc,
    geometry: fc.geometry()
  };
});


// Load district boundary for map display.
var district = ee.FeatureCollection(
  ASSET_ROOT + 'KILOMBERO_DISTRICT'
);

Map.centerObject(district, 9);

Map.addLayer(
  district.style({
    color: 'black',
    fillColor: '00000000',
    width: 2
  }),
  {},
  'Kilombero District'
);

// Display farm boundaries.
farms.forEach(function(farm) {

  Map.addLayer(
    farm.fc.style({
      color: 'red',
      fillColor: 'FF000022',
      width: 2
    }),
    {},
    farm.name
  );

});

print('Number of selected farms:', farms.length);


// ================================================================
// 3. SENTINEL-2 COLLECTION
// ================================================================

var COLLECTION_ID =
  'COPERNICUS/S2_SR_HARMONIZED';

var REFLECTANCE_SCALE = 0.0001;

var REFLECTANCE_BANDS = [
  'B2',
  'B3',
  'B4',
  'B5',
  'B6',
  'B7',
  'B8',
  'B8A',
  'B11',
  'B12'
];

var S2 = ee.ImageCollection(COLLECTION_ID)
  .filterDate(STUDY_START, STUDY_END);

print('Sentinel-2 collection ID:', COLLECTION_ID);
print('Product:', 'Level-2A Surface Reflectance');
print('Selected bands:', REFLECTANCE_BANDS);
print('Reflectance scale factor:', REFLECTANCE_SCALE);

print(
  'Total source images for study period:',
  S2.size()
);


// ================================================================
// 4. CLOUD AND CLOUD-SHADOW MASKING
// ================================================================

// Scene Classification Layer (SCL) exclusions:
//
// 0  = No data
// 1  = Saturated or defective pixels
// 3  = Cloud shadows
// 8  = Medium probability clouds
// 9  = High probability clouds
// 10 = Thin cirrus
// 11 = Snow or ice
//
// Retained classes include:
// 2 = Dark area pixels
// 4 = Vegetation
// 5 = Bare soil
// 6 = Water
// 7 = Unclassified
//
// Note: Retaining class 7 means some uncertain pixels may remain.
// SCL masking does not guarantee removal of all haze or cloud-edge
// contamination.

function maskS2(image) {

  var scl = image.select('SCL');

  var validSCL = scl.neq(0)
    .and(scl.neq(1))
    .and(scl.neq(3))
    .and(scl.neq(8))
    .and(scl.neq(9))
    .and(scl.neq(10))
    .and(scl.neq(11));

  var reflectance = image
    .select(REFLECTANCE_BANDS)
    .updateMask(validSCL);

  return reflectance.copyProperties(
    image,
    image.propertyNames()
  );
}


// ================================================================
// 5. EMPTY IMAGE FOR MONTHS WITH NO SOURCE IMAGERY
// ================================================================

var EMPTY_IMAGE = ee.Image.constant([
  0, 0, 0, 0, 0,
  0, 0, 0, 0, 0
])
.rename(REFLECTANCE_BANDS)
.updateMask(ee.Image.constant(0));


// ================================================================
// 6. PREPARE OUTPUT ARRAYS
// ================================================================

var monthlyImages = [];
var monthlyStatistics = [];


// Count valid observations for each pixel.
// Mean, minimum and maximum describe the spatial distribution
// of the per-pixel observation counts within each farm.

var observationReducer = ee.Reducer.mean()
  .combine({
    reducer2: ee.Reducer.min(),
    sharedInputs: true
  })
  .combine({
    reducer2: ee.Reducer.max(),
    sharedInputs: true
  });


// ================================================================
// 7. PROCESS EACH FARM AND MONTH
// ================================================================

farms.forEach(function(farm) {

  print('Processing farm:', farm.name);

  YEARS.forEach(function(year) {

    for (var month = 1; month <= 12; month++) {

      var monthStart = ee.Date.fromYMD(
        year, month, 1
      );

      var monthEnd = monthStart.advance(
        1, 'month'
      );

      // ----------------------------------------------------------
      // 7.1 SOURCE SCENES
      // ----------------------------------------------------------

      var rawMonthly = S2
        .filterBounds(farm.geometry)
        .filterDate(monthStart, monthEnd);

      var sourceSceneCount = rawMonthly.size();

      // ----------------------------------------------------------
      // 7.2 APPLY CLOUD AND SHADOW MASK
      // ----------------------------------------------------------

      var maskedMonthly = rawMonthly.map(maskS2);

      // ----------------------------------------------------------
      // 7.3 VALID OBSERVATION COUNT
      // ----------------------------------------------------------

      // Count valid B8 observations for every pixel.
      // The B8 mask is constrained by the SCL mask.

      var validObservationCount = maskedMonthly
        .select('B8')
        .count()
        .rename('valid_observation_count');

      // ----------------------------------------------------------
      // 7.4 MONTHLY MEDIAN COMPOSITE
      // ----------------------------------------------------------

      var medianComposite = ee.Image(
        ee.Algorithms.If(
          sourceSceneCount.gt(0),

          maskedMonthly
            .select(REFLECTANCE_BANDS)
            .median(),

          EMPTY_IMAGE
        )
      );

      // Convert stored integer reflectance values to
      // approximate surface reflectance values.

      var scaledComposite = medianComposite
        .multiply(REFLECTANCE_SCALE)
        .clip(farm.geometry)
        .set({
          farm_name: farm.name,
          farm_id: farm.id,
          ward: farm.ward,
          year: year,
          month: month,

          month_start:
            monthStart.format('YYYY-MM-dd'),

          month_end_exclusive:
            monthEnd.format('YYYY-MM-dd'),

          collection_id: COLLECTION_ID,

          source_scene_count: sourceSceneCount,

          reflectance_scale_factor:
            REFLECTANCE_SCALE
        });

      monthlyImages.push(scaledComposite);

      // ----------------------------------------------------------
      // 7.5 VALID OBSERVATION COUNT STATISTICS
      // ----------------------------------------------------------

      // SCL has 20 m spatial resolution.
      // Use 20 m for consistent quality statistics.

      var countStats = validObservationCount.reduceRegion({

        reducer: observationReducer,

        geometry: farm.geometry,

        scale: 20,

        maxPixels: 1e8,

        tileScale: 4

      });

      var meanCount = countStats.get(
        'valid_observation_count_mean'
      );

      var minCount = countStats.get(
        'valid_observation_count_min'
      );

      var maxCount = countStats.get(
        'valid_observation_count_max'
      );

      // ----------------------------------------------------------
      // 7.6 VALID PIXEL COVERAGE
      // ----------------------------------------------------------

      // Pixels with at least one valid observation are classified
      // as valid. The mean gives the proportion of the farm area
      // with valid data.

      var validPixelPercentage = validObservationCount
        .gt(0)
        .rename('valid_pixel')
        .reduceRegion({

          reducer: ee.Reducer.mean(),

          geometry: farm.geometry,

          scale: 20,

          maxPixels: 1e8,

          tileScale: 4

        })
        .get('valid_pixel');


      // ----------------------------------------------------------
      // 7.7 CORRECT NULL-HANDLING LOGIC
      // ----------------------------------------------------------

      // IMPORTANT:
      // ee.Algorithms.IsEqual() is converted into a numeric flag.
      //
      // 1 = value is not null
      // 0 = value is null
      //
      // Do not call .not() directly on ee.Algorithms.IsEqual().

      var meanIsNull = ee.Algorithms.IsEqual(
        meanCount, null
      );

      var hasValidPixels = ee.Number(
        ee.Algorithms.If(
          meanIsNull,
          0,
          1
        )
      );

      var coverageIsNull = ee.Algorithms.IsEqual(
        validPixelPercentage, null
      );

      var hasCoverage = ee.Number(
        ee.Algorithms.If(
          coverageIsNull,
          0,
          1
        )
      );

      // Safe internal values for comparisons.
      // Original missing values remain null in the exported table.

      var safeMeanCount = ee.Number(
        ee.Algorithms.If(
          hasValidPixels.eq(1),
          meanCount,
          0
        )
      );

      var safeValidPercentage = ee.Number(
        ee.Algorithms.If(
          hasCoverage.eq(1),
          validPixelPercentage,
          0
        )
      ).multiply(100);


      // ----------------------------------------------------------
      // 7.8 QUALITY CLASSIFICATION
      // ----------------------------------------------------------

      var qualityStatus = ee.Algorithms.If(

        sourceSceneCount.eq(0),

        'NO_SOURCE_SCENES',

        ee.Algorithms.If(

          hasValidPixels.eq(0),

          'NO_VALID_PIXELS_AFTER_MASKING',

          ee.Algorithms.If(

            hasCoverage.eq(0),

            'COVERAGE_STATISTICS_UNAVAILABLE',

            ee.Algorithms.If(

              safeValidPercentage.lt(50),

              'LOW_VALID_PIXEL_COVERAGE',

              ee.Algorithms.If(

                safeMeanCount.lt(2),

                'LIMITED_VALID_OBSERVATIONS',

                ee.Algorithms.If(

                  safeMeanCount.lt(4),

                  'MODERATE_OBSERVATION_SUPPORT',

                  'GOOD_OBSERVATION_SUPPORT'

                )

              )

            )

          )

        )

      );


      // ----------------------------------------------------------
      // 7.9 CREATE MONTHLY QUALITY RECORD
      // ----------------------------------------------------------

      var statisticsFeature = ee.Feature(null, {

        farm_name: farm.name,

        farm_id: farm.id,

        ward: farm.ward,

        year: year,

        month: month,

        month_start:
          monthStart.format('YYYY-MM-dd'),

        month_end_exclusive:
          monthEnd.format('YYYY-MM-dd'),

        collection_id: COLLECTION_ID,

        source_scene_count: sourceSceneCount,

        valid_observation_mean:
          ee.Algorithms.If(
            hasValidPixels.eq(1),
            meanCount,
            null
          ),

        valid_observation_min:
          ee.Algorithms.If(
            hasValidPixels.eq(1),
            minCount,
            null
          ),

        valid_observation_max:
          ee.Algorithms.If(
            hasValidPixels.eq(1),
            maxCount,
            null
          ),

        valid_pixel_coverage_percent:
          ee.Algorithms.If(
            hasCoverage.eq(1),
            safeValidPercentage,
            null
          ),

        quality_status: qualityStatus,

        reflectance_scale_factor:
          REFLECTANCE_SCALE

      });

      monthlyStatistics.push(statisticsFeature);

    }

  });

});


// ================================================================
// 8. BUILD FINAL IMAGE AND TABLE COLLECTIONS
// ================================================================

var monthlyCompositeCollection =
  ee.ImageCollection.fromImages(monthlyImages);

var qualityTable =
  ee.FeatureCollection(monthlyStatistics);

print(
  'Expected number of farm-month records:',
  6 * 5 * 12
);

print(
  'Actual number of quality records:',
  qualityTable.size()
);

print(
  'Number of monthly farm composites:',
  monthlyCompositeCollection.size()
);

print(
  'First 10 quality records:',
  qualityTable.limit(10)
);


// ================================================================
// 9. QUALITY STATUS SUMMARY
// ================================================================

var qualitySummary = qualityTable
  .aggregate_histogram('quality_status');

print(
  'Quality status summary:',
  qualitySummary
);


// Identify periods requiring inspection.

var problematicPeriods = qualityTable.filter(
  ee.Filter.inList('quality_status', [

    'NO_SOURCE_SCENES',

    'NO_VALID_PIXELS_AFTER_MASKING',

    'COVERAGE_STATISTICS_UNAVAILABLE',

    'LOW_VALID_PIXEL_COVERAGE',

    'LIMITED_VALID_OBSERVATIONS'

  ])
);

print(
  'Number of problematic periods:',
  problematicPeriods.size()
);

print(
  'Problematic periods:',
  problematicPeriods.limit(50)
);


// ================================================================
// 10. CHART: VALID OBSERVATION COUNTS
// ================================================================

var observationChart = ui.Chart.feature.groups({

  features: qualityTable.filter(
    ee.Filter.notNull([
      'valid_observation_mean'
    ])
  ),

  xProperty: 'month_start',

  yProperty: 'valid_observation_mean',

  seriesProperty: 'farm_name'

})
.setChartType('LineChart')
.setOptions({

  title:
    'Monthly Mean Valid Sentinel-2 Observations (2021-2025)',

  hAxis: {
    title: 'Month',
    slantedText: true,
    slantedTextAngle: 60
  },

  vAxis: {
    title: 'Mean valid observations per pixel'
  },

  lineWidth: 1,

  pointSize: 2,

  legend: {
    position: 'right'
  }

});

print(observationChart);


// ================================================================
// 11. CHART: VALID PIXEL COVERAGE
// ================================================================

var coverageChart = ui.Chart.feature.groups({

  features: qualityTable.filter(
    ee.Filter.notNull([
      'valid_pixel_coverage_percent'
    ])
  ),

  xProperty: 'month_start',

  yProperty: 'valid_pixel_coverage_percent',

  seriesProperty: 'farm_name'

})
.setChartType('LineChart')
.setOptions({

  title:
    'Monthly Valid Pixel Coverage by Farm (2021-2025)',

  hAxis: {
    title: 'Month',
    slantedText: true,
    slantedTextAngle: 60
  },

  vAxis: {
    title: 'Valid farm area (%)',

    viewWindow: {
      min: 0,
      max: 100
    }
  },

  lineWidth: 1,

  pointSize: 2,

  legend: {
    position: 'right'
  }

});

print(coverageChart);


// ================================================================
// 12. DISPLAY AN EXAMPLE MONTHLY COMPOSITE
// ================================================================

// Change these parameters to inspect another farm and month.

var DISPLAY_FARM = 'Chita 01';

var DISPLAY_YEAR = 2025;

var DISPLAY_MONTH = 6;

var displayImage = monthlyCompositeCollection
  .filter(
    ee.Filter.eq('farm_name', DISPLAY_FARM)
  )
  .filter(
    ee.Filter.eq('year', DISPLAY_YEAR)
  )
  .filter(
    ee.Filter.eq('month', DISPLAY_MONTH)
  )
  .first();

Map.addLayer(

  displayImage,

  {
    bands: ['B4', 'B3', 'B2'],

    min: 0.02,

    max: 0.30,

    gamma: 1.2
  },

  'True Colour Composite: ' +
    DISPLAY_FARM + ' ' +
    DISPLAY_YEAR + '-' + DISPLAY_MONTH

);

Map.addLayer(

  displayImage,

  {
    bands: ['B8', 'B4', 'B3'],

    min: 0.02,

    max: 0.40,

    gamma: 1.2
  },

  'False Colour Composite: ' +
    DISPLAY_FARM + ' ' +
    DISPLAY_YEAR + '-' + DISPLAY_MONTH

);


// ================================================================
// 13. EXPORT COMPLETE QUALITY TABLE
// ================================================================

Export.table.toDrive({

  collection: qualityTable,

  description:
    'Kilombero_Sentinel2_Monthly_Quality_2021_2025',

  folder:
    'Kilombero_GEE_Results',

  fileNamePrefix:
    'Kilombero_Sentinel2_Monthly_Quality_2021_2025',

  fileFormat: 'CSV'

});


// ================================================================
// 14. EXPORT PROBLEMATIC PERIODS
// ================================================================

Export.table.toDrive({

  collection: problematicPeriods,

  description:
    'Kilombero_Sentinel2_Problematic_Periods_2021_2025',

  folder:
    'Kilombero_GEE_Results',

  fileNamePrefix:
    'Kilombero_Sentinel2_Problematic_Periods_2021_2025',

  fileFormat: 'CSV'

});


// ================================================================
// 15. FINAL TECHNICAL INFORMATION
// ================================================================

print('============================================');

print('SENTINEL-2 PROCESSING SUMMARY');

print('============================================');

print('Collection ID:', COLLECTION_ID);

print(
  'Product:',
  'Sentinel-2 Level-2A Surface Reflectance'
);

print(
  'Study dates:',
  '2021-01-01 to 2025-12-31'
);

print(
  'Compositing interval:',
  'Monthly median'
);

print(
  'Cloud masking:',
  'SCL classes 8 and 9'
);

print(
  'Cloud-shadow masking:',
  'SCL class 3'
);

print(
  'Cirrus masking:',
  'SCL class 10'
);

print(
  'Reflectance scaling:',
  'Multiply source values by 0.0001'
);

print(
  'Quality statistics resolution:',
  '20 metres'
);

print(
  'B2, B3, B4, B8 resolution:',
  '10 metres'
);

print(
  'B5, B6, B7, B8A, B11, B12 resolution:',
  '20 metres'
);

print('Selected farms:', 6);

print('Study years:', 5);

print('Expected monthly records:', 360);

print('============================================');
