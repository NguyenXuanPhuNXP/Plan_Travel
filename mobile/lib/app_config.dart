import 'package:flutter/foundation.dart';

/// Values supplied by Flutter's --dart-define-from-file=.env.
class AppConfig {
  static const apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: kDebugMode ? 'http://10.0.2.2:5000/api' : '',
  );
  static const googleServerClientId = String.fromEnvironment(
    'GOOGLE_SERVER_CLIENT_ID',
  );
  static const geoapifyApiKey = String.fromEnvironment('GEOAPIFY_API_KEY');
  static const osmTileUrl = String.fromEnvironment(
    'OSM_TILE_URL',
    defaultValue: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  );
  static const geoapifyTileUrl = String.fromEnvironment(
    'GEOAPIFY_TILE_URL',
    defaultValue: 'https://maps.geoapify.com/v1/tile/osm-carto/{z}/{x}/{y}.png?apiKey={apiKey}',
  );
  static const mapAttributionUrl = String.fromEnvironment(
    'MAP_ATTRIBUTION_URL',
    defaultValue: 'https://www.openstreetmap.org/copyright',
  );

  static String get mapTileUrl =>
      (geoapifyApiKey.isEmpty ? osmTileUrl : geoapifyTileUrl).replaceAll(
        '{apiKey}',
        Uri.encodeQueryComponent(geoapifyApiKey),
      );
}
