
/***************************************************************
 CORRECTED SCRIPT 1
 MASIKA AND VULI RAINFALL INVESTIGATION

 Project: gen-lang-client-0910275153
 Study area: Six selected farms, Kilombero, Tanzania

 Study years: Five most recent completed calendar years.
 If run in 2026: 2021–2025.

 Vuli:   1 November–31 January
 Masika: 1 March–31 May

 Historical reference: 1981–2020

 IMPORTANT CORRECTIONS:
 1. Does not print the entire CHIRPS collection.
 2. Samples rainfall at each farm centroid.
 3. Handles null rainfall and baseline statistics.
 4. Never substitutes zero for missing observations.
***************************************************************/

// =============================================================
// 1. PROJECT AND STUDY PERIOD
// =============================================================

var PROJECT = 'gen-lang-client-0910275153';
var ROOT = 'projects/' + PROJECT + '/assets/';

var analysisYear = new Date().getFullYear();

var firstYear = analysisYear - 5;
var lastYear = analysisYear - 1;

print('Project', PROJECT);
print('Analysis year', analysisYear);
print('First study year', firstYear);
print('Last study year', lastYear);

// =============================================================
// 2. FARM ASSETS
// =============================================================

var farms = [
  {
    id: 'CHITA_01',
    name: 'Chita Farm 01',
    ward: 'Chita'
  },
  {
    id: 'CHITA_02',
    name: 'Chita Farm 02',
    ward: 'Chita'
  },
  {
    id: 'KIDATU_FARM',
    name: 'Kidatu Farm',
    ward: 'Kidatu'
  },
  {
    id: 'SUGAR_PLANTATION',
    name: 'Kilombero Sugar Plantation',
    ward: 'Kidatu'
  },
  {
    id: 'ISANGO_COCOA_FARM',
    name: 'Isango Cocoa Farm',
    ward: 'Mngeta'
  },
  {
    id: 'KILOMBERO_PLANTATIONS_LTD',
    name: 'Kilombero Plantations LTD',
    ward: 'Mngeta'
  }
];

// Load farm boundaries.

farms = farms.map(function(farm) {

  farm.fc = ee.FeatureCollection(
    ROOT + farm.id
  );

  farm.geometry = farm.fc.geometry();

  // CHIRPS is approximately 5 km.
  // Use the farm centroid to sample its representative
  // CHIRPS grid cell rather than averaging a small polygon
  // that may contain no pixel centre.

  farm.samplePoint = farm.geometry.centroid(1);

  return farm;
});

// Display boundaries.

var farmBoundaries = ee.FeatureCollection(
  farms.map(function(farm) {

    return ee.Feature(farm.geometry, {
      farm_id: farm.id,
      farm_name: farm.name,
      ward_name: farm.ward
    });

  })
);

Map.centerObject(farmBoundaries, 10);

Map.addLayer(
  farmBoundaries,
  {color: 'yellow'},
  'Six study farms'
);

// =============================================================
// 3. CHIRPS DAILY RAINFALL
// =============================================================

var chirps = ee.ImageCollection(
  'UCSB-CHG/CHIRPS/DAILY'
).select('precipitation');

// DO NOT print the complete CHIRPS collection.
// It contains too many daily images for the Code Editor
// to display as a collection.

print(
  'Rainfall dataset',
  'UCSB-CHG/CHIRPS/DAILY'
);

print(
  'CHIRPS study-period image count',
  chirps.filterDate(
    firstYear + '-01-01',
    (lastYear + 1) + '-06-01'
  ).size()
);

// =============================================================
// 4. SEASON DEFINITIONS
// =============================================================

var seasons = [

  {
    name: 'Vuli',
    startMonth: 11,
    startDay: 1,
    endYearOffset: 1,
    endMonth: 2,
    endDay: 1
  },

  {
    name: 'Masika',
    startMonth: 3,
    startDay: 1,
    endYearOffset: 0,
    endMonth: 6,
    endDay: 1
  }

];

// The end date is exclusive in GEE filterDate().

function makeDateString(year, month, day) {

  var m = month < 10 ? '0' + month : '' + month;
  var d = day < 10 ? '0' + day : '' + day;

  return year + '-' + m + '-' + d;
}

function getSeasonDates(year, season) {

  var start = makeDateString(
    year,
    season.startMonth,
    season.startDay
  );

  var endYear = year + season.endYearOffset;

  var endExclusive = makeDateString(
    endYear,
    season.endMonth,
    season.endDay
  );

  var endInclusive = new Date(
    Date.parse(endExclusive + 'T00:00:00Z') - 86400000
  ).toISOString().slice(0, 10);

  return {
    start: start,
    endExclusive: endExclusive,
    endInclusive: endInclusive
  };
}

// =============================================================
// 5. RAINFALL STATISTICS FUNCTION
// =============================================================

function rainfallStatistics(samplePoint, start, end) {

  var collection = chirps.filterDate(start, end);

  var imageCount = collection.size();

  // Total seasonal rainfall.
  var totalRainfall = collection
    .sum()
    .rename('rainfall_mm');

  // Number of days receiving at least 1 mm.
  var wetDaysImage = collection.map(function(image) {

    return image.gte(1)
      .rename('wet_days');

  }).sum();

  // Combine the two bands for one spatial reduction.
  var combined = totalRainfall.addBands(
    wetDaysImage
  );

  // Extract the CHIRPS grid-cell value at the farm centroid.
  var reduced = combined.reduceRegion({

    reducer: ee.Reducer.first(),

    geometry: samplePoint,

    scale: 5566,

    maxPixels: 1000000,

    bestEffort: false

  });

  return ee.Dictionary({

    rainfall_mm: reduced.get('rainfall_mm'),

    wet_days: reduced.get('wet_days'),

    image_count: imageCount

  });
}

// =============================================================
// 6. HISTORICAL RAINFALL REFERENCE
// =============================================================

function historicalSeasonalDistribution(
  samplePoint,
  season
) {

  var historicalYears = ee.List.sequence(
    1981,
    2020
  );

  var historicalFeatures = ee.FeatureCollection(

    historicalYears.map(function(year) {

      year = ee.Number(year);

      var start = ee.Date.fromYMD(
        year,
        season.startMonth,
        season.startDay
      );

      var end = ee.Date.fromYMD(
        year.add(season.endYearOffset),
        season.endMonth,
        season.endDay
      );

      var stats = rainfallStatistics(
        samplePoint,
        start,
        end
      );

      return ee.Feature(null, {

        year: year,

        rainfall_mm: stats.get('rainfall_mm'),

        wet_days: stats.get('wet_days')

      });

    })

  );

  // Exclude years with unavailable rainfall values.
  // Missing values are not treated as zero.

  var validHistorical = historicalFeatures.filter(
    ee.Filter.notNull(['rainfall_mm'])
  );

  var validHistoricalCount = validHistorical.size();

  var percentileResults = validHistorical.reduceColumns({

    reducer: ee.Reducer.percentile([25, 50, 75]),

    selectors: ['rainfall_mm']

  });

  return ee.Dictionary({

    p25: percentileResults.get('p25'),

    median: percentileResults.get('p50'),

    p75: percentileResults.get('p75'),

    valid_historical_years: validHistoricalCount

  });
}

// =============================================================
// 7. FARM × SEASON × YEAR ANALYSIS
// =============================================================

var results = ee.FeatureCollection([]);

farms.forEach(function(farm) {

  seasons.forEach(function(season) {

    // Historical reference is calculated separately
    // for each farm and candidate season.

    var baseline = historicalSeasonalDistribution(
      farm.samplePoint,
      season
    );

    for (
      var year = firstYear;
      year <= lastYear;
      year++
    ) {

      var dates = getSeasonDates(
        year,
        season
      );

      var stats = rainfallStatistics(
        farm.samplePoint,
        dates.start,
        dates.endExclusive
      );

      var rainfallRaw = stats.get('rainfall_mm');

      var wetDaysRaw = stats.get('wet_days');

      var p25Raw = baseline.get('p25');

      var medianRaw = baseline.get('median');

      var p75Raw = baseline.get('p75');

      // Detect missing values before numerical operations.

      var rainfallMissing = ee.Algorithms.IsEqual(
        rainfallRaw,
        null
      );

      var wetDaysMissing = ee.Algorithms.IsEqual(
        wetDaysRaw,
        null
      );

      var p25Missing = ee.Algorithms.IsEqual(
        p25Raw,
        null
      );

      var medianMissing = ee.Algorithms.IsEqual(
        medianRaw,
        null
      );

      // Safe internal values are used only to prevent
      // null numerical operations.
      // They are NEVER exported as rainfall observations.

      var safeRainfall = ee.Number(
        ee.Algorithms.If(
          rainfallMissing,
          0,
          rainfallRaw
        )
      );

      var safeWetDays = ee.Number(
        ee.Algorithms.If(
          wetDaysMissing,
          0,
          wetDaysRaw
        )
      );

      var safeP25 = ee.Number(
        ee.Algorithms.If(
          p25Missing,
          0,
          p25Raw
        )
      );

      var safeMedian = ee.Number(
        ee.Algorithms.If(
          medianMissing,
          0,
          medianRaw
        )
      );

      // Classify the seasonal rainfall.
      // Missing observations are classified as unavailable.

      var status = ee.String(

        ee.Algorithms.If(

          rainfallMissing,

          'UNAVAILABLE_NO_VALID_CHIRPS_PIXEL',

          ee.Algorithms.If(

            wetDaysMissing,

            'INCOMPLETE_WET_DAY_STATISTICS',

            ee.Algorithms.If(

              p25Missing,

              'INSUFFICIENT_HISTORICAL_REFERENCE',

              ee.Algorithms.If(

                medianMissing,

                'INSUFFICIENT_HISTORICAL_REFERENCE',

                ee.Algorithms.If(

                  safeRainfall.lt(10).and(
                    safeWetDays.lte(2)
                  ),

                  'NEAR_ZERO_RAINFALL',

                  ee.Algorithms.If(

                    safeRainfall.lt(safeP25),

                    'BELOW_HISTORICAL_Q25',

                    ee.Algorithms.If(

                      safeRainfall.lt(safeMedian),

                      'BELOW_HISTORICAL_MEDIAN',

                      'AT_OR_ABOVE_HISTORICAL_MEDIAN'

                    )

                  )

                )

              )

            )

          )

        )

      );

      // Export actual missing values as null.
      // Do not export safeRainfall or safeWetDays.

      var output = ee.Feature(null, {

        project: PROJECT,

        farm_id: farm.id,

        farm_name: farm.name,

        ward_name: farm.ward,

        season: season.name,

        season_start_year: year,

        start_date_inclusive: dates.start,

        end_date_inclusive: dates.endInclusive,

        end_date_exclusive_GEE: dates.endExclusive,

        rainfall_mm: rainfallRaw,

        wet_days: wetDaysRaw,

        daily_images_available: stats.get('image_count'),

        historical_1981_2020_p25_mm: p25Raw,

        historical_1981_2020_median_mm: medianRaw,

        historical_1981_2020_p75_mm: p75Raw,

        valid_historical_years:
          baseline.get('valid_historical_years'),

        rainfall_status: status,

        rainfall_source: 'CHIRPS Daily',

        rainfall_sampling:
          'CHIRPS grid-cell value at farm centroid',

        wet_day_definition:
          'Daily rainfall >= 1 mm',

        near_zero_rule:
          'Seasonal rainfall < 10 mm AND no more than 2 wet days',

        historical_reference_period:
          '1981–2020'

      });

      results = results.merge(
        ee.FeatureCollection([output])
      );

    }

  });

});

// =============================================================
// 8. DISPLAY RESULTS
// =============================================================

print(
  'Masika and Vuli rainfall analysis',
  results
);

print(
  'Number of farm-season-year records',
  results.size()
);

// Show Vuli separately.

var vuliResults = results.filter(
  ee.Filter.eq('season', 'Vuli')
);

print(
  'Vuli rainfall results',
  vuliResults
);

print(
  'Vuli seasonal rainfall by farm',

  ui.Chart.feature.groups(
    vuliResults,
    'season_start_year',
    'rainfall_mm',
    'farm_name'
  )
  .setChartType('LineChart')
  .setOptions({

    title: 'Vuli seasonal rainfall by farm',

    hAxis: {
      title: 'Season starting year'
    },

    vAxis: {
      title: 'Rainfall (mm)'
    },

    lineWidth: 2,

    pointSize: 4,

    interpolateNulls: false

  })
);

// Show Masika separately.

var masikaResults = results.filter(
  ee.Filter.eq('season', 'Masika')
);

print(
  'Masika rainfall results',
  masikaResults
);

print(
  'Masika seasonal rainfall by farm',

  ui.Chart.feature.groups(
    masikaResults,
    'season_start_year',
    'rainfall_mm',
    'farm_name'
  )
  .setChartType('LineChart')
  .setOptions({

    title: 'Masika seasonal rainfall by farm',

    hAxis: {
      title: 'Season starting year'
    },

    vAxis: {
      title: 'Rainfall (mm)'
    },

    lineWidth: 2,

    pointSize: 4,

    interpolateNulls: false

  })
);

// =============================================================
// 9. EXPORT RESULTS
// =============================================================

Export.table.toDrive({

  collection: results,

  description:
    'Kilombero_Masika_Vuli_Rainfall_Corrected_' +
    firstYear + '_' + lastYear,

  folder: 'Kilombero_GEE_Results',

  fileFormat: 'CSV'

});

// =============================================================
// 10. END
// =============================================================

print(
  'Analysis completed. Check the Tasks tab for CSV export.'
);
