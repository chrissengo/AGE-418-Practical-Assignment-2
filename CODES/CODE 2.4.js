
/********************************************************************
 PROJECT: gen-lang-client-0910275153

 TITLE:
 ESTIMATION AND COMPARISON OF VEGETATION ESTABLISHMENT,
 PEAK AND DECLINE FOR MASIKA AND VULI SEASONS

 STUDY AREA:
 Six purposively selected farms in Kilombero District, Tanzania.

 STUDY PERIOD:
 Five most recent completed calendar years.
 Example: 2021–2025 when run in 2026.

 SATELLITE:
 Sentinel-2 Surface Reflectance Harmonized.

 OUTPUTS:
 1. Farm-season-year phenology estimates.
 2. Monthly NDVI observations.
 3. Ward-level descriptive comparisons.
 4. Farm-level seasonal comparison charts.
 5. Ward-level seasonal comparison charts.
 6. CSV exports.

 IMPORTANT:
 Vegetation events are estimated from NDVI.
 They are NOT confirmed planting or harvesting dates.
********************************************************************/


// ==================================================================
// 1. PROJECT SETTINGS AND STUDY PERIOD
// ==================================================================

var PROJECT = 'gen-lang-client-0910275153';

var ROOT = 'projects/' + PROJECT + '/assets/';

var analysisYear = new Date().getFullYear();

var firstYear = analysisYear - 5;

var lastYear = analysisYear - 1;

// Study period for five completed calendar years.

var studyStart = firstYear + '-01-01';

// Include June of the year following the last study year.
// This is necessary to complete the Masika 5-month window.

var studyEnd = (lastYear + 1) + '-07-01';

print('PROJECT', PROJECT);

print('ANALYSIS YEAR', analysisYear);

print('FIRST STUDY YEAR', firstYear);

print('LAST STUDY YEAR', lastYear);

print('SATELLITE DATA PERIOD', studyStart + ' to ' + studyEnd);


// ==================================================================
// 2. FARM ASSET DEFINITIONS
// ==================================================================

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


// Load assets.

farms = farms.map(function(farm) {

  farm.fc = ee.FeatureCollection(
    ROOT + farm.id
  );

  farm.geometry = farm.fc.geometry();

  return farm;

});


// Create combined farm boundaries.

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

  'Six selected farms'

);


// ==================================================================
// 3. SEASONAL VEGETATION OBSERVATION WINDOWS
// ==================================================================

// Each season is assigned to its starting year.
//
// Vuli 2025:
// October 2025 – February 2026.
//
// Masika 2025:
// February 2025 – June 2025.
//
// These are vegetation observation windows, not claims that
// the candidate rainfall season or crop cycle occurred.

var seasons = [

  {

    name: 'Vuli',

    startMonth: 10,

    startDay: 1,

    durationMonths: 5

  },

  {

    name: 'Masika',

    startMonth: 2,

    startDay: 1,

    durationMonths: 5

  }

];


// ==================================================================
// 4. SENTINEL-2 COLLECTION AND CLOUD MASKING
// ==================================================================

var s2Raw = ee.ImageCollection(
  'COPERNICUS/S2_SR_HARMONIZED'
)

.filterBounds(farmBoundaries.geometry())

.filterDate(studyStart, studyEnd);


print(
  'Sentinel-2 study-period image count',
  s2Raw.size()
);


// Cloud and shadow masking.

function prepareSentinel2(image) {

  var scl = image.select('SCL');

  // Remove:
  // 1 = saturated/defective
  // 3 = cloud shadow
  // 8 = medium probability cloud
  // 9 = high probability cloud
  // 10 = cirrus
  // 11 = snow/ice

  var mask = scl.neq(1)

    .and(scl.neq(3))

    .and(scl.neq(8))

    .and(scl.neq(9))

    .and(scl.neq(10))

    .and(scl.neq(11));


  // Convert reflectance to surface reflectance scale.

  var reflectance = image

    .updateMask(mask)

    .select(
      ['B4', 'B8'],
      ['RED', 'NIR']
    )

    .multiply(0.0001);


  // Calculate NDVI.

  var ndvi = reflectance

    .normalizedDifference(
      ['NIR', 'RED']
    )

    .rename('NDVI');


  return ndvi.copyProperties(

    image,

    [
      'system:time_start',
      'system:index'
    ]

  );

}


var s2 = s2Raw.map(prepareSentinel2);


// ==================================================================
// 5. MONTHLY NDVI STATISTICS FUNCTION
// ==================================================================

function calculateMonthlyNDVI(
  farmGeometry,
  monthStart
) {

  monthStart = ee.Date(monthStart);

  var monthEnd = monthStart.advance(1, 'month');


  var monthlyCollection = s2

    .filterBounds(farmGeometry)

    .filterDate(monthStart, monthEnd);


  var sceneCount = monthlyCollection.size();


  // Monthly median NDVI composite.

  var monthlyImage = monthlyCollection.median();


  // Median NDVI for the farm.

  var ndviStatistics = ee.Dictionary(

    ee.Algorithms.If(

      sceneCount.gt(0),

      monthlyImage.reduceRegion({

        reducer: ee.Reducer.median(),

        geometry: farmGeometry,

        scale: 10,

        maxPixels: 1e9,

        bestEffort: true

      }),

      ee.Dictionary({})

    )

  );


  // Number of valid NDVI pixels.
  // This is a pixel count, not a percentage of farm area.

  var pixelStatistics = ee.Dictionary(

    ee.Algorithms.If(

      sceneCount.gt(0),

      monthlyImage.reduceRegion({

        reducer: ee.Reducer.count(),

        geometry: farmGeometry,

        scale: 10,

        maxPixels: 1e9,

        bestEffort: true

      }),

      ee.Dictionary({})

    )

  );


  return ee.Dictionary({

    NDVI: ndviStatistics.get('NDVI'),

    valid_pixels: pixelStatistics.get('NDVI'),

    scene_count: sceneCount

  });

}


// ==================================================================
// 6. INITIALIZE OUTPUT TABLES
// ==================================================================

var monthlyResults = ee.FeatureCollection([]);

var phenologyResults = ee.FeatureCollection([]);

var wardResults = ee.FeatureCollection([]);

var comparisonResults = ee.FeatureCollection([]);



// ==================================================================
// 7. FARM × SEASON × YEAR PHENOLOGY ANALYSIS
// ==================================================================

farms.forEach(function(farm) {

  seasons.forEach(function(season) {

    for (
      var year = firstYear;
      year <= lastYear;
      year++
    ) {


      var seasonStart = ee.Date.fromYMD(

        year,

        season.startMonth,

        season.startDay

      );


      // ------------------------------------------------------------
      // 7A. CREATE FIVE MONTHLY OBSERVATIONS
      // ------------------------------------------------------------

      var monthlyFeatures = ee.FeatureCollection([]);


      for (
        var monthIndex = 0;
        monthIndex < season.durationMonths;
        monthIndex++
      ) {


        var monthStart = seasonStart.advance(

          monthIndex,

          'month'

        );


        var monthlyStats = calculateMonthlyNDVI(

          farm.geometry,

          monthStart

        );


        var monthlyFeature = ee.Feature(null, {

          farm_id: farm.id,

          farm_name: farm.name,

          ward_name: farm.ward,

          season: season.name,

          season_start_year: year,

          month_index: monthIndex,

          month: monthStart.format('YYYY-MM'),

          NDVI: monthlyStats.get('NDVI'),

          valid_pixels: monthlyStats.get('valid_pixels'),

          sentinel2_scenes: monthlyStats.get('scene_count')

        });


        monthlyFeatures = monthlyFeatures.merge(

          ee.FeatureCollection([monthlyFeature])

        );


      }


      // Add all monthly observations to the output table.

      monthlyResults = monthlyResults.merge(

        monthlyFeatures

      );


      // ------------------------------------------------------------
      // 7B. SELECT VALID MONTHLY OBSERVATIONS
      // ------------------------------------------------------------

      var validMonths = monthlyFeatures

        .filter(
          ee.Filter.notNull(['NDVI'])
        )

        .sort('month_index');


      var validMonthCount = validMonths.size();


      // ------------------------------------------------------------
      // 7C. FALLBACK RESULT FOR INSUFFICIENT OBSERVATIONS
      // ------------------------------------------------------------

      var insufficientResult = ee.Feature(null, {

        farm_id: farm.id,

        farm_name: farm.name,

        ward_name: farm.ward,

        season: season.name,

        season_start_year: year,

        observation_window_start:
          seasonStart.format('YYYY-MM-dd'),

        observation_window_end_exclusive:
          seasonStart.advance(5, 'month')
            .format('YYYY-MM-dd'),

        valid_months: validMonthCount,

        baseline_NDVI: null,

        peak_NDVI: null,

        minimum_NDVI: null,

        NDVI_amplitude: null,

        establishment_threshold: null,

        establishment_month: null,

        peak_month: null,

        decline_month: null,

        establishment_status: 'NOT_ESTIMATED',

        decline_status: 'NOT_ESTIMATED',

        phenology_status: 'INSUFFICIENT_VALID_MONTHS',

        remote_sensing_confidence: 'INSUFFICIENT'

      });


      // ------------------------------------------------------------
      // 7D. PHENOLOGY CALCULATION
      // ------------------------------------------------------------

      var calculatePhenology = function() {


        // First valid month is the observed baseline.

        var baselineFeature = ee.Feature(

          validMonths.first()

        );


        var baselineNDVI = ee.Number(

          baselineFeature.get('NDVI')

        );


        var baselineIndex = ee.Number(

          baselineFeature.get('month_index')

        );


        // Maximum and minimum observed NDVI.

        var peakFeature = ee.Feature(

          validMonths.sort('NDVI', false).first()

        );


        var minimumNDVI = ee.Number(

          validMonths.aggregate_min('NDVI')

        );


        var peakNDVI = ee.Number(

          peakFeature.get('NDVI')

        );


        var peakIndex = ee.Number(

          peakFeature.get('month_index')

        );


        var amplitude = peakNDVI.subtract(

          minimumNDVI

        );


        // Vegetation rise above the first valid observation.

        var riseAmplitude = peakNDVI.subtract(

          baselineNDVI

        );


        // Threshold for vegetation establishment and decline.
        //
        // 20% of the observed rise above the baseline.

        var threshold = baselineNDVI.add(

          riseAmplitude.multiply(0.20)

        );


        // ---------------------------------------------------------
        // ESTABLISHMENT
        // ---------------------------------------------------------

        var establishmentCandidates = validMonths.map(

          function(feature) {

            var ndvi = ee.Number(

              feature.get('NDVI')

            );

            var index = ee.Number(

              feature.get('month_index')

            );


            var candidate = ndvi.gte(threshold)

              .and(index.gt(baselineIndex))

              .and(index.lte(peakIndex));


            return feature.set(

              'establishment_candidate',

              candidate

            );

          }

        ).filter(

          ee.Filter.eq(
            'establishment_candidate',
            1
          )

        ).sort('month_index');


        var establishmentAvailable =
          establishmentCandidates.size().gt(0);


        var establishmentMonth = ee.Algorithms.If(

          establishmentAvailable,

          ee.Feature(
            establishmentCandidates.first()
          ).get('month'),

          null

        );


        // ---------------------------------------------------------
        // DECLINE
        // ---------------------------------------------------------

        var declineCandidates = validMonths.map(

          function(feature) {

            var ndvi = ee.Number(

              feature.get('NDVI')

            );

            var index = ee.Number(

              feature.get('month_index')

            );


            var candidate = ndvi.lte(threshold)

              .and(index.gt(peakIndex));


            return feature.set(

              'decline_candidate',

              candidate

            );

          }

        ).filter(

          ee.Filter.eq(
            'decline_candidate',
            1
          )

        ).sort('month_index');


        var declineAvailable =
          declineCandidates.size().gt(0);


        var declineMonth = ee.Algorithms.If(

          declineAvailable,

          ee.Feature(
            declineCandidates.first()
          ).get('month'),

          null

        );


        // ---------------------------------------------------------
        // SIGNAL STRENGTH AND CONFIDENCE
        // ---------------------------------------------------------

        var sufficientRise = riseAmplitude.gte(0.10);


        var status = ee.String(

          ee.Algorithms.If(

            sufficientRise.not(),

            'NO_CLEAR_RISING_VEGETATION_SIGNAL',

            ee.Algorithms.If(

              establishmentAvailable.not(),

              'ESTABLISHMENT_NOT_OBSERVED',

              ee.Algorithms.If(

                declineAvailable,

                'ESTABLISHMENT_PEAK_AND_DECLINE_ESTIMATED',

                'ESTABLISHMENT_AND_PEAK_ESTIMATED_DECLINE_NOT_OBSERVED'

              )

            )

          )

        );


        var establishmentStatus = ee.String(

          ee.Algorithms.If(

            sufficientRise.not(),

            'NOT_ESTIMATED_WEAK_SIGNAL',

            ee.Algorithms.If(

              establishmentAvailable,

              'ESTIMATED',

              'NOT_OBSERVED'

            )

          )

        );


        var declineStatus = ee.String(

          ee.Algorithms.If(

            sufficientRise.not(),

            'NOT_ESTIMATED_WEAK_SIGNAL',

            ee.Algorithms.If(

              declineAvailable,

              'ESTIMATED',

              'NOT_OBSERVED_WITHIN_WINDOW'

            )

          )

        );


        var confidence = ee.String(

          ee.Algorithms.If(

            riseAmplitude.gte(0.20)
              .and(validMonthCount.eq(5)),

            'STRONG_REMOTE_SENSING_SIGNAL',

            ee.Algorithms.If(

              riseAmplitude.gte(0.10)
                .and(validMonthCount.gte(4)),

              'MODERATE_REMOTE_SENSING_SIGNAL',

              'LOW_REMOTE_SENSING_SIGNAL'

            )

          )

        );


        // ---------------------------------------------------------
        // OUTPUT FEATURE
        // ---------------------------------------------------------

        return ee.Feature(null, {

          farm_id: farm.id,

          farm_name: farm.name,

          ward_name: farm.ward,

          season: season.name,

          season_start_year: year,

          observation_window_start:
            seasonStart.format('YYYY-MM-dd'),

          observation_window_end_exclusive:
            seasonStart.advance(5, 'month')
              .format('YYYY-MM-dd'),

          valid_months: validMonthCount,

          baseline_month: baselineFeature.get('month'),

          baseline_NDVI: baselineNDVI,

          peak_NDVI: peakNDVI,

          minimum_NDVI: minimumNDVI,

          NDVI_amplitude: amplitude,

          rising_NDVI_amplitude: riseAmplitude,

          establishment_threshold: threshold,

          establishment_month: ee.Algorithms.If(
            sufficientRise,
            establishmentMonth,
            null
          ),

          peak_month: peakFeature.get('month'),

          decline_month: ee.Algorithms.If(
            sufficientRise,
            declineMonth,
            null
          ),

          establishment_status: establishmentStatus,

          decline_status: declineStatus,

          phenology_status: status,

          remote_sensing_confidence: confidence,

          threshold_method:
            'First valid NDVI baseline + 20% of observed rise',

          interpretation:
            'Vegetation signal only; not confirmed planting or harvest',

          independent_field_validation:
            'Not supplied; field validation required'

        });

      };


      // Require at least four valid monthly observations.
      // Otherwise, do not estimate the phenological events.

      var finalFeature = ee.Feature(

        ee.Algorithms.If(

          validMonthCount.gte(4),

          calculatePhenology(),

          insufficientResult

        )

      );


      phenologyResults = phenologyResults.merge(

        ee.FeatureCollection([finalFeature])

      );


    }

  });

});


// ==================================================================
// 8. FARM-LEVEL PHENOLOGY RESULTS
// ==================================================================

print(
  'FARM × SEASON × YEAR PHENOLOGY RESULTS',
  phenologyResults
);


print(
  'Total farm-season-year records',
  phenologyResults.size()
);


// Count successful estimates.

var successfulResults = phenologyResults.filter(

  ee.Filter.eq(

    'phenology_status',

    'ESTABLISHMENT_PEAK_AND_DECLINE_ESTIMATED'

  )

);


print(
  'Records with establishment, peak and decline estimated',
  successfulResults.size()
);


// ==================================================================
// 9. MASIKA AND VULI COMPARISON FOR EACH FARM
// ==================================================================

var vuliResults = phenologyResults.filter(

  ee.Filter.eq('season', 'Vuli')

);


var masikaResults = phenologyResults.filter(

  ee.Filter.eq('season', 'Masika')

);


// Print both seasonal datasets separately.

print('VULI FARM RESULTS', vuliResults);

print('MASIKA FARM RESULTS', masikaResults);


// Farm-specific seasonal comparison charts.

farms.forEach(function(farm) {


  var farmData = phenologyResults

    .filter(
      ee.Filter.eq('farm_id', farm.id)
    )

    .filter(
      ee.Filter.notNull(['NDVI_amplitude'])
    );


  print(

    'Masika versus Vuli NDVI amplitude: ' + farm.name,

    ui.Chart.feature.groups(

      farmData,

      'season_start_year',

      'NDVI_amplitude',

      'season'

    )

    .setChartType('LineChart')

    .setOptions({

      title:
        farm.name + ': Masika and Vuli vegetation amplitude',

      hAxis: {
        title: 'Season starting year'
      },

      vAxis: {
        title: 'NDVI amplitude'
      },

      lineWidth: 2,

      pointSize: 5,

      interpolateNulls: false

    })

  );


});


// ==================================================================
// 10. COMPARISON OF FARMS WITHIN EACH WARD
// ==================================================================

var wardNames = [

  'Chita',

  'Kidatu',

  'Mngeta'

];


wardNames.forEach(function(ward) {


  var wardFarmData = phenologyResults

    .filter(
      ee.Filter.eq('ward_name', ward)
    )

    .filter(
      ee.Filter.notNull(['NDVI_amplitude'])
    );


  seasons.forEach(function(season) {


    var wardSeasonData = wardFarmData.filter(

      ee.Filter.eq('season', season.name)

    );


    print(

      ward + ' ward: ' + season.name +
      ' comparison between selected farms',

      ui.Chart.feature.groups(

        wardSeasonData,

        'season_start_year',

        'NDVI_amplitude',

        'farm_name'

      )

      .setChartType('LineChart')

      .setOptions({

        title:
          ward + ' ward - ' + season.name +
          ' vegetation amplitude by selected farm',

        hAxis: {
          title: 'Season starting year'
        },

        vAxis: {
          title: 'NDVI amplitude'
        },

        lineWidth: 2,

        pointSize: 4,

        interpolateNulls: false

      })

    );


  });


});


// ==================================================================
// 11. WARD-LEVEL DESCRIPTIVE SUMMARY
// ==================================================================

wardNames.forEach(function(ward) {


  seasons.forEach(function(season) {


    for (
      var year = firstYear;
      year <= lastYear;
      year++
    ) {


      var selected = phenologyResults

        .filter(
          ee.Filter.eq('ward_name', ward)
        )

        .filter(
          ee.Filter.eq('season', season.name)
        )

        .filter(
          ee.Filter.eq('season_start_year', year)
        )

        .filter(
          ee.Filter.notNull(['NDVI_amplitude'])
        );


      var wardFeature = ee.Feature(null, {

        ward_name: ward,

        season: season.name,

        season_start_year: year,

        farms_with_valid_estimates: selected.size(),

        selected_farms_in_ward:
          ward === 'Chita' ? 2 : 2,

        mean_NDVI_amplitude:
          selected.aggregate_mean('NDVI_amplitude'),

        mean_peak_NDVI:
          selected.aggregate_mean('peak_NDVI'),

        mean_baseline_NDVI:
          selected.aggregate_mean('baseline_NDVI'),

        mean_rising_NDVI_amplitude:
          selected.aggregate_mean('rising_NDVI_amplitude'),

        comparison_scope:
          'Selected purposive farms only; not representative of the whole ward or district'

      });


      wardResults = wardResults.merge(

        ee.FeatureCollection([wardFeature])

      );


    }

  });

});


print(
  'WARD-LEVEL DESCRIPTIVE RESULTS',
  wardResults
);


// ==================================================================
// 12. COMPARISON BETWEEN WARDS
// ==================================================================

seasons.forEach(function(season) {


  var selectedSeason = wardResults.filter(

    ee.Filter.eq('season', season.name)

  );


  print(

    'Ward comparison: ' + season.name,

    ui.Chart.feature.groups(

      selectedSeason,

      'season_start_year',

      'mean_NDVI_amplitude',

      'ward_name'

    )

    .setChartType('LineChart')

    .setOptions({

      title:
        season.name +
        ' mean vegetation amplitude: selected farms by ward',

      hAxis: {
        title: 'Season starting year'
      },

      vAxis: {
        title: 'Mean NDVI amplitude'
      },

      lineWidth: 2,

      pointSize: 5,

      interpolateNulls: false

    })

  );


});


// ==================================================================
// 13. DIRECT MASIKA–VULI DIFFERENCE TABLE
// ==================================================================

farms.forEach(function(farm) {


  for (
    var year = firstYear;
    year <= lastYear;
    year++
  ) {


    var masikaRecord = phenologyResults

      .filter(
        ee.Filter.eq('farm_id', farm.id)
      )

      .filter(
        ee.Filter.eq('season', 'Masika')
      )

      .filter(
        ee.Filter.eq('season_start_year', year)
      );


    var vuliRecord = phenologyResults

      .filter(
        ee.Filter.eq('farm_id', farm.id)
      )

      .filter(
        ee.Filter.eq('season', 'Vuli')
      )

      .filter(
        ee.Filter.eq('season_start_year', year)
      );


    var hasBoth = masikaRecord.size().gt(0)

      .and(vuliRecord.size().gt(0));


    var masikaAmplitude = ee.Algorithms.If(

      hasBoth,

      ee.Feature(masikaRecord.first())
        .get('NDVI_amplitude'),

      null

    );


    var vuliAmplitude = ee.Algorithms.If(

      hasBoth,

      ee.Feature(vuliRecord.first())
        .get('NDVI_amplitude'),

      null

    );


    var masikaValueMissing = ee.Algorithms.IsEqual(

      masikaAmplitude,

      null

    );


    var vuliValueMissing = ee.Algorithms.IsEqual(

      vuliAmplitude,

      null

    );


    var difference = ee.Algorithms.If(

      masikaValueMissing.or(vuliValueMissing),

      null,

      ee.Number(masikaAmplitude).subtract(

        ee.Number(vuliAmplitude)

      )

    );


    var comparisonFeature = ee.Feature(null, {

      farm_id: farm.id,

      farm_name: farm.name,

      ward_name: farm.ward,

      year: year,

      Masika_NDVI_amplitude: masikaAmplitude,

      Vuli_NDVI_amplitude: vuliAmplitude,

      Masika_minus_Vuli_amplitude: difference,

      comparison_status: ee.Algorithms.If(

        masikaValueMissing.or(vuliValueMissing),

        'INCOMPLETE_COMPARISON',

        'BOTH_SEASONS_AVAILABLE'

      )

    });


    comparisonResults = comparisonResults.merge(

      ee.FeatureCollection([comparisonFeature])

    );


  }

});


print(
  'DIRECT MASIKA–VULI FARM COMPARISON',
  comparisonResults
);


// ==================================================================
// 14. EXPORT FARM-LEVEL PHENOLOGY
// ==================================================================

Export.table.toDrive({

  collection: phenologyResults,

  description:
    'Kilombero_Farm_Phenology_' +
    firstYear + '_' + lastYear,

  folder: 'Kilombero_GEE_Results',

  fileFormat: 'CSV'

});


// ==================================================================
// 15. EXPORT MONTHLY NDVI PROFILES
// ==================================================================

Export.table.toDrive({

  collection: monthlyResults,

  description:
    'Kilombero_Monthly_NDVI_' +
    firstYear + '_' + lastYear,

  folder: 'Kilombero_GEE_Results',

  fileFormat: 'CSV'

});


// ==================================================================
// 16. EXPORT WARD-LEVEL SUMMARY
// ==================================================================

Export.table.toDrive({

  collection: wardResults,

  description:
    'Kilombero_Ward_Phenology_Comparison_' +
    firstYear + '_' + lastYear,

  folder: 'Kilombero_GEE_Results',

  fileFormat: 'CSV'

});


// ==================================================================
// 17. EXPORT DIRECT MASIKA–VULI COMPARISON
// ==================================================================

Export.table.toDrive({

  collection: comparisonResults,

  description:
    'Kilombero_Masika_Vuli_Comparison_' +
    firstYear + '_' + lastYear,

  folder: 'Kilombero_GEE_Results',

  fileFormat: 'CSV'

});


// ==================================================================
// 18. COMPLETION MESSAGE
// ==================================================================

print(
  'PHENOLOGY ANALYSIS FINISHED'
);

print(
  'Open the Tasks tab and run the four CSV export tasks.'
);

print(
  'Interpretation warning:',
  'All vegetation events are remotely sensed estimates. ' +
  'They are not confirmed planting, crop maturity or harvest dates.'
);
