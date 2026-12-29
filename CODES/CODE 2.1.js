
/******************************************************************
 KILOMBERO PROJECT
 TEMPORAL COVERAGE AND ACQUISITION DATE ANALYSIS

 GEE PROJECT:
 gen-lang-client-0910275153

 SPATIAL UNITS:
 1 District
 3 Wards
 6 Farms

 YEARS:
 Automatically identifies the five most recent completed
 calendar years at the time this script is executed.

 DATASETS:
 Sentinel-1 GRD
 Sentinel-2 SR Harmonized
 CHIRPS Daily
 ERA5-Land Daily Aggregated

 OUTPUT:
 1. Period availability CSV
 2. Actual acquisition dates CSV

 IMPORTANT:
 Missing observations are NOT replaced with zero.
******************************************************************/


// ================================================================
// 1. PROJECT AND ASSET CONFIGURATION
// ================================================================

var ASSET_ROOT =
  'projects/gen-lang-client-0910275153/assets/';

var district = ee.FeatureCollection(
  ASSET_ROOT + 'KILOMBERO_DISTRICT'
);

var chitaWard = ee.FeatureCollection(
  ASSET_ROOT + 'CHITA_WARD'
);

var kidatuWard = ee.FeatureCollection(
  ASSET_ROOT + 'KIDATU_WARD'
);

var mngetaWard = ee.FeatureCollection(
  ASSET_ROOT + 'MNGETA_WARD'
);


// Farm definitions
var farmDefinitions = [
  {
    asset: 'CHITA_01',
    farm_id: 'CHITA_01',
    farm_name: 'Chita 01',
    ward: 'Chita'
  },
  {
    asset: 'CHITA_02',
    farm_id: 'CHITA_02',
    farm_name: 'Chita 02',
    ward: 'Chita'
  },
  {
    asset: 'KIDATU_FARM',
    farm_id: 'KIDATU_FARM',
    farm_name: 'Farm Kidatu Ward',
    ward: 'Kidatu'
  },
  {
    asset: 'SUGAR_PLANTATION',
    farm_id: 'SUGAR_PLANTATION',
    farm_name: 'Kilombero Sugar Plantation',
    ward: 'Kidatu'
  },
  {
    asset: 'ISANGO_COCOA_FARM',
    farm_id: 'ISANGO_COCOA_FARM',
    farm_name: 'Isango Cocoa Farm',
    ward: 'Mngeta'
  },
  {
    asset: 'KILOMBERO_PLANTATIONS_LTD',
    farm_id: 'KILOMBERO_PLANTATIONS_LTD',
    farm_name: 'Kilombero Plantations LTD',
    ward: 'Mngeta'
  }
];


// Import farms and standardize their properties.
var farms = ee.FeatureCollection(
  farmDefinitions.map(function(item) {

    var source = ee.FeatureCollection(
      ASSET_ROOT + item.asset
    );

    return ee.Feature(
      source.geometry(),
      {
        farm_id: item.farm_id,
        farm_name: item.farm_name,
        ward_name: item.ward,
        asset_name: item.asset
      }
    );

  })
);

var studyArea = farms.geometry();


// ================================================================
// 2. AUTOMATICALLY IDENTIFY FIVE COMPLETED YEARS
// ================================================================

// Use the date on the computer running the script.
// GEE period filtering uses the dates generated here.

var analysisDate = new Date();

var analysisYear = analysisDate.getFullYear();

var firstYear = analysisYear - 5;

var lastYear = analysisYear - 1;

var annualStartText = firstYear + '-01-01';

var annualEndText = (lastYear + 1) + '-01-01';

print('ANALYSIS DATE:', analysisDate.toISOString());

print('FIRST COMPLETED YEAR:', firstYear);

print('LAST COMPLETED YEAR:', lastYear);

print(
  'ANNUAL ANALYSIS PERIOD:',
  annualStartText + ' to ' +
  lastYear + '-12-31 (inclusive)'
);


// ================================================================
// 3. SEASONAL WINDOWS
// ================================================================

// These are investigation windows.
// They do not assume that every farm experiences two
// distinct cropping seasons.
//
// Vuli: November–January
// Masika: March–May
// Msimu: November–April
//
// Season year is the year in which the period starts.

var seasonDefinitions = [
  {
    name: 'Vuli',
    startMonth: 11,
    startDay: 1,
    endMonth: 2,
    endDay: 1,
    endYearOffset: 1
  },
  {
    name: 'Masika',
    startMonth: 3,
    startDay: 1,
    endMonth: 6,
    endDay: 1,
    endYearOffset: 0
  },
  {
    name: 'Msimu',
    startMonth: 11,
    startDay: 1,
    endMonth: 5,
    endDay: 1,
    endYearOffset: 1
  }
];


// ================================================================
// 4. GENERATE ALL ANALYSIS PERIODS
// ================================================================

var periods = [];


// Annual periods
for (var year = firstYear; year <= lastYear; year++) {

  periods.push({
    period_type: 'Annual',
    period_name: 'Annual',
    period_year: year,

    start: year + '-01-01',
    endExclusive: (year + 1) + '-01-01',

    expectedDays:
      (Date.UTC(year + 1, 0, 1) -
       Date.UTC(year, 0, 1)) / 86400000
  });

}


// Seasonal periods
for (var y = firstYear; y <= lastYear; y++) {

  seasonDefinitions.forEach(function(season) {

    var start = new Date(Date.UTC(
      y,
      season.startMonth - 1,
      season.startDay
    ));

    var endExclusive = new Date(Date.UTC(
      y + season.endYearOffset,
      season.endMonth - 1,
      season.endDay
    ));

    var inclusiveEnd = new Date(
      endExclusive.getTime() - 86400000
    );

    periods.push({
      period_type: 'Seasonal',
      period_name: season.name,
      period_year: y,

      start: start.toISOString().slice(0, 10),

      endExclusive:
        endExclusive.toISOString().slice(0, 10),

      expectedDays:
        (endExclusive.getTime() -
         start.getTime()) / 86400000
    });

  });

}


// Show complete period register.
print('ALL ANALYSIS PERIODS:', periods);


// ================================================================
// 5. IMPORT DATASETS
// ================================================================

// Sentinel-1 GRD
var sentinel1 = ee.ImageCollection(
  'COPERNICUS/S1_GRD'
)
.filterBounds(studyArea)
.filter(
  ee.Filter.eq('instrumentMode', 'IW')
)
.filter(
  ee.Filter.listContains(
    'transmitterReceiverPolarisation',
    'VV'
  )
)
.filter(
  ee.Filter.listContains(
    'transmitterReceiverPolarisation',
    'VH'
  )
)
.filterDate(
  annualStartText,
  // Include adjacent months needed by final season.
  // For Vuli and Msimu of the final year, this extends
  // into the following calendar year.
  (lastYear + 2) + '-06-01'
);


// Sentinel-2
var sentinel2 = ee.ImageCollection(
  'COPERNICUS/S2_SR_HARMONIZED'
)
.filterBounds(studyArea)
.filterDate(
  annualStartText,
  (lastYear + 2) + '-06-01'
);


// CHIRPS Daily
var chirps = ee.ImageCollection(
  'UCSB-CHG/CHIRPS/DAILY'
)
.filterBounds(studyArea)
.filterDate(
  annualStartText,
  (lastYear + 2) + '-06-01'
);


// ERA5-Land Daily Aggregated
var era5 = ee.ImageCollection(
  'ECMWF/ERA5_LAND/DAILY_AGGR'
)
.filterBounds(studyArea)
.filterDate(
  annualStartText,
  (lastYear + 2) + '-06-01'
);


// ================================================================
// 6. DATASET REGISTRY
// ================================================================

var datasets = [
  {
    name: 'Sentinel-1 GRD',
    collection: sentinel1,
    daily: false,
    dateProperty: 'system:time_start'
  },
  {
    name: 'Sentinel-2 SR Harmonized',
    collection: sentinel2,
    daily: false,
    dateProperty: 'system:time_start'
  },
  {
    name: 'CHIRPS Daily',
    collection: chirps,
    daily: true,
    dateProperty: 'system:time_start'
  },
  {
    name: 'ERA5-Land Daily Aggregated',
    collection: era5,
    daily: true,
    dateProperty: 'system:time_start'
  }
];


// ================================================================
// 7. FUNCTION: GENERATE PERIOD AVAILABILITY REPORT
// ================================================================

var availabilityResults = [];

periods.forEach(function(period) {

  var start = ee.Date(period.start);

  var end = ee.Date(period.endExclusive);

  datasets.forEach(function(dataset) {

    var collection = dataset.collection
      .filterDate(start, end);

    farms.toList(farms.size()).evaluate(
      function(farmList) {

        farmList.forEach(function(farmInfo) {

          var farm = ee.Feature(farmInfo);

          var farmID = farm.get('farm_id');

          var farmName = farm.get('farm_name');

          var wardName = farm.get('ward_name');

          var farmCollection = collection.filterBounds(
            farm.geometry()
          );

          var imageCount = farmCollection.size();

          var expectedDays = period.expectedDays;

          var actualDates = farmCollection
            .aggregate_array('system:time_start')
            .map(function(timestamp) {

              return ee.Date(timestamp)
                .format('YYYY-MM-dd');

            })
            .distinct()
            .sort();

          var uniqueDateCount = actualDates.size();

          var missingDays = ee.Number(expectedDays)
            .subtract(uniqueDateCount)
            .max(0);

          var completeness = ee.Algorithms.If(
            dataset.daily,
            uniqueDateCount.divide(expectedDays)
              .multiply(100),
            null
          );

          var status;

          if (dataset.daily) {

            status = ee.Algorithms.If(
              imageCount.eq(0),
              'UNAVAILABLE',
              ee.Algorithms.If(
                uniqueDateCount.lt(expectedDays),
                'TEMPORALLY_INCOMPLETE',
                'DAILY_RECORD_COMPLETE'
              )
            );

          } else {

            status = ee.Algorithms.If(
              imageCount.eq(0),
              'UNAVAILABLE',
              'ACQUISITIONS_AVAILABLE'
            );

          }

          var feature = ee.Feature(null, {

            farm_id: farmID,

            farm_name: farmName,

            ward_name: wardName,

            dataset: dataset.name,

            period_type: period.period_type,

            period_name: period.period_name,

            period_year: period.period_year,

            start_date_inclusive: period.start,

            end_date_inclusive:
              ee.Date(period.endExclusive)
                .advance(-1, 'day')
                .format('YYYY-MM-dd'),

            end_date_exclusive: period.endExclusive,

            expected_calendar_days: expectedDays,

            image_count: imageCount,

            unique_acquisition_dates: uniqueDateCount,

            missing_daily_records: ee.Algorithms.If(
              dataset.daily,
              missingDays,
              null
            ),

            temporal_completeness_percent: completeness,

            acquisition_dates: actualDates,

            availability_status: status

          });

          availabilityResults.push(feature);

        });

      }
    );

  });

});


// ================================================================
// 8. CREATE ACQUISITION DATE TABLE
// ================================================================

// Separate table with one row per actual acquisition date.
// This is useful for auditing and documenting the observations.

var acquisitionResults = [];

periods.forEach(function(period) {

  var start = ee.Date(period.start);

  var end = ee.Date(period.endExclusive);

  datasets.forEach(function(dataset) {

    var collection = dataset.collection
      .filterDate(start, end);

    farms.toList(farms.size()).evaluate(
      function(farmList) {

        farmList.forEach(function(farmInfo) {

          var farm = ee.Feature(farmInfo);

          var farmCollection = collection.filterBounds(
            farm.geometry()
          );

          var dateFeatures = farmCollection.map(
            function(image) {

              var date = ee.Date(
                image.get('system:time_start')
              );

              return ee.Feature(null, {

                farm_id: farm.get('farm_id'),

                farm_name: farm.get('farm_name'),

                ward_name: farm.get('ward_name'),

                dataset: dataset.name,

                period_type: period.period_type,

                period_name: period.period_name,

                period_year: period.period_year,

                period_start: period.start,

                period_end_inclusive:
                  ee.Date(period.endExclusive)
                    .advance(-1, 'day')
                    .format('YYYY-MM-dd'),

                acquisition_date:
                  date.format('YYYY-MM-dd'),

                acquisition_datetime_UTC:
                  date.format('YYYY-MM-dd HH:mm:ss'),

                image_id: image.get('system:index'),

                system_time_start:
                  image.get('system:time_start')

              });

            }
          );

          acquisitionResults.push(dateFeatures);

        });

      }
    );

  });

});


// ================================================================
// 9. EXPORT RESULTS
// ================================================================

// NOTE:
// This export section is intentionally executed after the
// asynchronous farm-list evaluations complete.
//
// The evaluation callbacks below are asynchronous. Use the
// consolidated export implementation in Section 10.


// ================================================================
// 10. CONSOLIDATED SERVER-SIDE EXPORT
// ================================================================

// Create a server-side farm-period-dataset availability table.
// This version avoids asynchronous client-side task creation.

var farmList = farms.toList(farms.size());

var periodFeatures = ee.FeatureCollection(
  periods.map(function(period) {

    return ee.Feature(null, period);

  })
);


var availabilityTable = ee.FeatureCollection(
  farmList.map(function(farmObject) {

    var farm = ee.Feature(farmObject);

    var farmPeriods = periodFeatures.map(
      function(periodFeature) {

        var period = ee.Feature(periodFeature);

        var start = ee.Date(
          period.get('start')
        );

        var end = ee.Date(
          period.get('endExclusive')
        );

        var periodName = period.get('period_name');

        var periodType = period.get('period_type');

        var periodYear = period.get('period_year');

        var expectedDays = ee.Number(
          period.get('expectedDays')
        );

        var datasetFeatures = ee.FeatureCollection(
          datasets.map(function(dataset) {

            var filtered = dataset.collection
              .filterBounds(farm.geometry())
              .filterDate(start, end);

            var count = filtered.size();

            var dates = ee.List(
              filtered.aggregate_array(
                'system:time_start'
              )
            ).map(function(t) {

              return ee.Date(t).format('YYYY-MM-dd');

            }).distinct().sort();

            var uniqueCount = dates.size();

            var isDaily = dataset.daily;

            var missing = expectedDays.subtract(
              uniqueCount
            ).max(0);

            var status;

            if (isDaily) {

              status = ee.Algorithms.If(
                count.eq(0),
                'UNAVAILABLE',
                ee.Algorithms.If(
                  uniqueCount.lt(expectedDays),
                  'TEMPORALLY_INCOMPLETE',
                  'DAILY_RECORD_COMPLETE'
                )
              );

            } else {

              status = ee.Algorithms.If(
                count.eq(0),
                'UNAVAILABLE',
                'ACQUISITIONS_AVAILABLE'
              );

            }

            return ee.Feature(null, {

              farm_id: farm.get('farm_id'),

              farm_name: farm.get('farm_name'),

              ward_name: farm.get('ward_name'),

              dataset: dataset.name,

              period_type: periodType,

              period_name: periodName,

              period_year: periodYear,

              start_date_inclusive:
                period.get('start'),

              end_date_inclusive:
                end.advance(-1, 'day').format('YYYY-MM-dd'),

              end_date_exclusive:
                period.get('endExclusive'),

              expected_calendar_days: expectedDays,

              image_count: count,

              unique_acquisition_dates: uniqueCount,

              missing_daily_records:
                ee.Algorithms.If(
                  isDaily,
                  missing,
                  null
                ),

              temporal_completeness_percent:
                ee.Algorithms.If(
                  isDaily,
                  uniqueCount.divide(expectedDays)
                    .multiply(100),
                  null
                ),

              acquisition_dates: dates,

              availability_status: status

            });

          })
        );

        return datasetFeatures;

      }
    );

    return farmPeriods.flatten();

  })
).flatten();


// Actual acquisition date records
var acquisitionTable = ee.FeatureCollection(
  farmList.map(function(farmObject) {

    var farm = ee.Feature(farmObject);

    var farmPeriods = periodFeatures.map(
      function(periodFeature) {

        var period = ee.Feature(periodFeature);

        var start = ee.Date(
          period.get('start')
        );

        var end = ee.Date(
          period.get('endExclusive')
        );

        var datasetCollections = ee.FeatureCollection(
          datasets.map(function(dataset) {

            var filtered = dataset.collection
              .filterBounds(farm.geometry())
              .filterDate(start, end);

            return filtered.map(function(image) {

              var date = ee.Date(
                image.get('system:time_start')
              );

              return ee.Feature(null, {

                farm_id: farm.get('farm_id'),

                farm_name: farm.get('farm_name'),

                ward_name: farm.get('ward_name'),

                dataset: dataset.name,

                period_type: period.get('period_type'),

                period_name: period.get('period_name'),

                period_year: period.get('period_year'),

                period_start:
                  period.get('start'),

                period_end_inclusive:
                  end.advance(-1, 'day')
                    .format('YYYY-MM-dd'),

                acquisition_date:
                  date.format('YYYY-MM-dd'),

                acquisition_datetime_UTC:
                  date.format('YYYY-MM-dd HH:mm:ss'),

                image_id: image.get('system:index')

              });

            });

          })
        ).flatten();

        return datasetCollections;

      }
    );

    return farmPeriods.flatten();

  })
).flatten();


// ================================================================
// 11. PRINT RESULTS
// ================================================================

print('PROJECT:', 'gen-lang-client-0910275153');

print('ANALYSIS DATE:', analysisDate.toISOString());

print('ANALYSIS YEARS:', firstYear, 'to', lastYear);

print('FARM COUNT:', farms.size());

print('DISTRICT BOUNDARY:', district);

print('CHITA WARD:', chitaWard);

print('KIDATU WARD:', kidatuWard);

print('MNGETA WARD:', mngetaWard);

print('SENTINEL-1 COLLECTION:', sentinel1);

print('SENTINEL-2 COLLECTION:', sentinel2);

print('CHIRPS COLLECTION:', chirps);

print('ERA5 COLLECTION:', era5);

print('PERIOD REGISTER:', periodFeatures);

print('AVAILABILITY REPORT:', availabilityTable);

print('ACQUISITION DATE REPORT:', acquisitionTable);


// ================================================================
// 12. EXPORT TO GOOGLE DRIVE
// ================================================================

Export.table.toDrive({

  collection: availabilityTable,

  description:
    'KILOMBERO_PERIOD_AVAILABILITY',

  folder:
    'KILOMBERO_TEMPORAL_ANALYSIS',

  fileFormat: 'CSV'

});


Export.table.toDrive({

  collection: acquisitionTable,

  description:
    'KILOMBERO_ACQUISITION_DATES',

  folder:
    'KILOMBERO_TEMPORAL_ANALYSIS',

  fileFormat: 'CSV'

});


// ================================================================
// 13. FINAL INTERPRETATION WARNINGS
// ================================================================

print(
  'TEMPORAL WARNING:',
  'Satellite acquisition counts do not indicate valid ' +
  'cloud-free observations for every farm pixel.'
);

print(
  'DAILY DATA WARNING:',
  'Daily completeness compares unique image dates with ' +
  'expected calendar days. It does not establish pixel-level validity.'
);

print(
  'SEASONAL WARNING:',
  'Vuli, Masika and Msimu are investigation windows. ' +
  'Their occurrence and agricultural significance must be assessed.'
);

print(
  'MISSING DATA:',
  'Unavailable observations remain unavailable. ' +
  'They are never replaced with zero.'
);

print(
  'DATE CONVENTION:',
  'All acquisition dates are UTC calendar dates. ' +
  'GEE filterDate uses an exclusive ending date.'
);
