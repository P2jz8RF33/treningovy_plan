<?php
/**
 * Vygeneruje testovací TCX/GPX soubory do tests/fixtures.
 *
 * Fixtury se verzují, takže skript není potřeba pouštět – slouží jen k tomu,
 * když je chceš vyrobit znovu (nebo si pohrát s čísly).
 *
 * Spuštění:  php tests/make_fixtures.php
 */

declare(strict_types=1);

$dir = __DIR__ . '/fixtures';

if (!is_dir($dir)) {
    mkdir($dir, 0775, true);
}

function iso(int $ts): string
{
    return gmdate('Y-m-d\TH:i:s\Z', $ts);
}

function tcx_point(int $baseTs, int $t, float $dist, float $lat, float $lon, float $ele, int $hr, int $cad): string
{
    return "          <Trackpoint>\n"
        . '            <Time>' . iso($baseTs + $t) . "</Time>\n"
        . '            <Position>' . "\n"
        . '              <LatitudeDegrees>' . number_format($lat, 6, '.', '') . "</LatitudeDegrees>\n"
        . '              <LongitudeDegrees>' . number_format($lon, 6, '.', '') . "</LongitudeDegrees>\n"
        . "            </Position>\n"
        . '            <AltitudeMeters>' . number_format($ele, 1, '.', '') . "</AltitudeMeters>\n"
        . '            <DistanceMeters>' . number_format($dist, 1, '.', '') . "</DistanceMeters>\n"
        . "            <HeartRateBpm>\n"
        . '              <Value>' . $hr . "</Value>\n"
        . "            </HeartRateBpm>\n"
        . '            <Cadence>' . $cad . "</Cadence>\n"
        . "          </Trackpoint>\n";
}

function tcx_doc(string $sport, int $baseTs, string $lapXml): string
{
    return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
        . "<TrainingCenterDatabase xmlns=\"http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2\">\n"
        . "  <Activities>\n"
        . '    <Activity Sport="' . $sport . "\">\n"
        . '      <Id>' . iso($baseTs) . "</Id>\n"
        . $lapXml
        . "    </Activity>\n"
        . "  </Activities>\n"
        . "</TrainingCenterDatabase>\n";
}

// =====================================================================
// 1) cycling.tcx – 865 s, 5000 m, avg_hr 110, max_hr 134, 174 bodů
// =====================================================================
$baseTs = strtotime('2026-06-01T22:30:00Z');   // 00:30 Praha 2. 6. 2026
$duration = 865;
$total = 5000.0;

$points = [];
$raw = 0.0;
$cum = [0.0];
for ($t = 5; $t <= $duration; $t += 5) {
    $speed = 5.78 * (1 + 0.2 * sin(2 * M_PI * $t / 200));
    $raw += $speed * 5;
    $cum[] = $raw;
}
$scale = $total / $raw;

$id = 0;
for ($t = 0; $t <= $duration; $t += 5) {
    $dist = $cum[$id] * $scale;
    $hr   = (int) round(112 + 22 * sin(2 * M_PI * $t / $duration));
    $ele  = 250 + 30 * sin(2 * M_PI * $t / 300);
    $lat  = 50.0800 + $dist / 111195.0;
    $lon  = 14.4300 + $dist / 70000.0;
    $cad  = 75 + (int) round(5 * sin(2 * M_PI * $t / 100));
    $points[] = tcx_point($baseTs, $t, $dist, $lat, $lon, $ele, $hr, $cad);
    $id++;
}

$lapXml = "      <Lap StartTime=\"" . iso($baseTs) . "\">\n"
    . "        <TotalTimeSeconds>865</TotalTimeSeconds>\n"
    . "        <DistanceMeters>5000</DistanceMeters>\n"
    . "        <MaximumSpeed>6.9</MaximumSpeed>\n"
    . "        <Calories>300</Calories>\n"
    . "        <AverageHeartRateBpm><Value>110</Value></AverageHeartRateBpm>\n"
    . "        <MaximumHeartRateBpm><Value>134</Value></MaximumHeartRateBpm>\n"
    . "        <Cadence>80</Cadence>\n"
    . "        <Track>\n"
    . implode('', $points)
    . "        </Track>\n"
    . "      </Lap>\n";

file_put_contents($dir . '/cycling.tcx', tcx_doc('Biking', $baseTs, $lapXml));
echo "cycling.tcx: " . count($points) . " bodů\n";

// =====================================================================
// 2) treadmill.tcx – bez Track (jen agregáty z Lap)
// =====================================================================
$treadTs = strtotime('2026-06-02T06:15:00Z');
$treadLap = "      <Lap StartTime=\"" . iso($treadTs) . "\">\n"
    . "        <TotalTimeSeconds>1800</TotalTimeSeconds>\n"
    . "        <DistanceMeters>5000</DistanceMeters>\n"
    . "        <Calories>400</Calories>\n"
    . "        <AverageHeartRateBpm><Value>140</Value></AverageHeartRateBpm>\n"
    . "        <MaximumHeartRateBpm><Value>160</Value></MaximumHeartRateBpm>\n"
    . "        <Cadence>84</Cadence>\n"
    . "      </Lap>\n";

file_put_contents($dir . '/treadmill.tcx', tcx_doc('Running', $treadTs, $treadLap));
echo "treadmill.tcx\n";

// =====================================================================
// 3) multisport.tcx – dvě <Activity>, bere se první + warning
// =====================================================================
$multiTs = strtotime('2026-06-03T08:00:00Z');
$bikeLap = "      <Lap StartTime=\"" . iso($multiTs) . "\">\n"
    . "        <TotalTimeSeconds>865</TotalTimeSeconds>\n"
    . "        <DistanceMeters>5000</DistanceMeters>\n"
    . "        <Calories>300</Calories>\n"
    . "      </Lap>\n";
$runLap = "      <Lap StartTime=\"" . iso($multiTs + 900) . "\">\n"
    . "        <TotalTimeSeconds>600</TotalTimeSeconds>\n"
    . "        <DistanceMeters>2000</DistanceMeters>\n"
    . "        <Calories>250</Calories>\n"
    . "      </Lap>\n";

$multiXml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
    . "<TrainingCenterDatabase xmlns=\"http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2\">\n"
    . "  <Activities>\n"
    . "    <Activity Sport=\"Biking\">\n"
    . '      <Id>' . iso($multiTs) . "</Id>\n"
    . $bikeLap
    . "    </Activity>\n"
    . "    <Activity Sport=\"Running\">\n"
    . '      <Id>' . iso($multiTs + 900) . "</Id>\n"
    . $runLap
    . "    </Activity>\n"
    . "  </Activities>\n"
    . "</TrainingCenterDatabase>\n";

file_put_contents($dir . '/multisport.tcx', $multiXml);
echo "multisport.tcx\n";

// =====================================================================
// 4) gap.tcx – díra v záznamu (180 s) a stání (distance se nemění)
// =====================================================================
$gapTs = strtotime('2026-06-04T10:00:00Z');
$gapPoints = [
    [0, 0], [10, 30], [20, 60],
    [200, 150],   // díra 180 s → nezapočítá se
    [210, 180],
    [220, 180],   // stojí → nezapočítá se
];

$gapXmlPoints = '';
foreach ($gapPoints as $pair) {
    $gapXmlPoints .= tcx_point($gapTs, $pair[0], (float) $pair[1], 50.08, 14.43, 200.0, 120, 80);
}

$gapLap = "      <Lap StartTime=\"" . iso($gapTs) . "\">\n"
    . "        <TotalTimeSeconds>300</TotalTimeSeconds>\n"
    . "        <DistanceMeters>180</DistanceMeters>\n"
    . "        <Track>\n"
    . $gapXmlPoints
    . "        </Track>\n"
    . "      </Lap>\n";

file_put_contents($dir . '/gap.tcx', tcx_doc('Running', $gapTs, $gapLap));
echo "gap.tcx\n";

// =====================================================================
// 5) walk.gpx – bez HR, ~2,5 km, ele ano
// =====================================================================
$walkTs = strtotime('2026-06-05T15:00:00Z');
$walk = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
    . "<gpx version=\"1.1\" creator=\"fixture\" xmlns=\"http://www.topografix.com/GPX/1/1\">\n"
    . '  <metadata><time>' . iso($walkTs) . "</time></metadata>\n"
    . "  <trk>\n"
    . "    <name>Procházka</name>\n"
    . "    <type>walking</type>\n"
    . "    <trkseg>\n";

for ($i = 0; $i < 50; $i++) {
    $lat = 50.0800 + $i * 0.00045;
    $lon = 14.4300 + $i * 0.00025;
    $ele = 250 + 10 * sin(2 * M_PI * $i / 12);
    $walk .= '      <trkpt lat="' . number_format($lat, 6, '.', '') . '" lon="' . number_format($lon, 6, '.', '') . "\">\n"
        . '        <ele>' . number_format($ele, 1, '.', '') . "</ele>\n"
        . '        <time>' . iso($walkTs + $i * 10) . "</time>\n"
        . "      </trkpt>\n";
}

$walk .= "    </trkseg>\n  </trk>\n</gpx>\n";
file_put_contents($dir . '/walk.gpx', $walk);
echo "walk.gpx\n";

// =====================================================================
// 6) run-hr.gpx – s HR/kadencí v extensions, ~1,1 km
// =====================================================================
$runTs = strtotime('2026-06-06T17:30:00Z');
$run = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
    . "<gpx version=\"1.1\" creator=\"fixture\" xmlns=\"http://www.topografix.com/GPX/1/1\"\n"
    . "     xmlns:gpxtpx=\"http://www.garmin.com/xmlschemas/TrackPointExtension/v1\">\n"
    . '  <metadata><time>' . iso($runTs) . "</time></metadata>\n"
    . "  <trk>\n"
    . "    <name>Běh</name>\n"
    . "    <type>running</type>\n"
    . "    <trkseg>\n";

for ($i = 0; $i < 20; $i++) {
    $lat = 50.0800 + $i * 0.00045;
    $lon = 14.4300 + $i * 0.00025;
    $hr  = (int) round(140 + 10 * sin(2 * M_PI * $i / 20));
    $run .= '      <trkpt lat="' . number_format($lat, 6, '.', '') . '" lon="' . number_format($lon, 6, '.', '') . "\">\n"
        . '        <ele>' . number_format(250 + $i, 1, '.', '') . "</ele>\n"
        . '        <time>' . iso($runTs + $i * 10) . "</time>\n"
        . "        <extensions>\n"
        . "          <gpxtpx:TrackPointExtension>\n"
        . '            <gpxtpx:hr>' . $hr . "</gpxtpx:hr>\n"
        . "            <gpxtpx:cad>82</gpxtpx:cad>\n"
        . "          </gpxtpx:TrackPointExtension>\n"
        . "        </extensions>\n"
        . "      </trkpt>\n";
}

$run .= "    </trkseg>\n  </trk>\n</gpx>\n";
file_put_contents($dir . '/run-hr.gpx', $run);
echo "run-hr.gpx\n";

// =====================================================================
// 7) hr-clamp.tcx – meze HR zón (HR_ZONES 102/119/136/153) a clamp
//    HR bodu platí pro čas od předchozího bodu: 101 → Z1, 102 → Z2,
//    153 → Z5, 152 → Z4, 175 (nad poslední mezí) → Z5
// =====================================================================
$clampTs   = strtotime('2026-06-08T06:00:00Z');
$clampHr   = [80, 101, 102, 153, 152, 175];
$clampPts  = '';
$clampDist = 0.0;

foreach ($clampHr as $i => $clampValue) {
    $clampDist += 100;
    $clampPts  .= tcx_point($clampTs, $i * 10, $clampDist, 50.0800 + $i * 0.0009, 14.4300, 200, $clampValue, 80);
}

$clampLap = "      <Lap StartTime=\"" . iso($clampTs) . "\">\n"
    . "        <TotalTimeSeconds>50</TotalTimeSeconds>\n"
    . "        <DistanceMeters>600</DistanceMeters>\n"
    . "        <AverageHeartRateBpm><Value>120</Value></AverageHeartRateBpm>\n"
    . "        <MaximumHeartRateBpm><Value>175</Value></MaximumHeartRateBpm>\n"
    . "        <Track>\n"
    . $clampPts
    . "        </Track>\n"
    . "      </Lap>\n";

file_put_contents($dir . '/hr-clamp.tcx', tcx_doc('Biking', $clampTs, $clampLap));
echo "hr-clamp.tcx\n";

// =====================================================================
// 8) chybové soubory
// =====================================================================
file_put_contents($dir . '/notxml.tcx', "Tohle rozhodne neni XML, jen text prejmenovany na .tcx\n");
file_put_contents($dir . '/broken-xml.tcx', "<?xml version=\"1.0\"?>\n<TrainingCenterDatabase><Activities>\n");
file_put_contents($dir . '/unknown.xml', "<?xml version=\"1.0\"?>\n<kml><Document/></kml>\n");

echo "notxml.tcx, broken-xml.tcx, unknown.xml\n";

// =====================================================================
// 9) power.tcx – výkon v extensions (Garmin ns3:Watts)
// =====================================================================
$powerXml = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n"
    . "<TrainingCenterDatabase xmlns=\"http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2\"\n"
    . "    xmlns:ns3=\"http://www.garmin.com/xmlschemas/ActivityExtension/v2\">\n"
    . "  <Activities>\n"
    . "    <Activity Sport=\"Biking\">\n"
    . "      <Id>" . iso(strtotime('2026-06-07T09:00:00Z')) . "</Id>\n"
    . "      <Lap>\n"
    . "        <TotalTimeSeconds>20</TotalTimeSeconds>\n"
    . "        <DistanceMeters>200</DistanceMeters>\n"
    . "        <Track>\n";

$powerBase = strtotime('2026-06-07T09:00:00Z');
foreach ([[0, 0, 150], [10, 100, 250], [20, 200, 200]] as $row) {
    $powerXml .= "          <Trackpoint>\n"
        . '            <Time>' . iso($powerBase + $row[0]) . "</Time>\n"
        . '            <DistanceMeters>' . $row[1] . "</DistanceMeters>\n"
        . "            <Extensions><ns3:TPX><ns3:Watts>" . $row[2] . "</ns3:Watts></ns3:TPX></Extensions>\n"
        . "          </Trackpoint>\n";
}

$powerXml .= "        </Track>\n      </Lap>\n    </Activity>\n  </Activities>\n</TrainingCenterDatabase>\n";

file_put_contents($dir . '/power.tcx', $powerXml);
echo "power.tcx\n";
echo "HOTOVO\n";
