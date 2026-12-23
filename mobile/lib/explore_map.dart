import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api_client.dart';
import 'app_config.dart';
import 'travel_design.dart';

LatLng? placePoint(Json place) {
  final lat = double.tryParse('${place['latitude']}');
  final lon = double.tryParse('${place['longitude']}');
  if (lat == null ||
      lon == null ||
      !lat.isFinite ||
      !lon.isFinite ||
      lat.abs() > 90 ||
      lon.abs() > 180) {
    return null;
  }
  return LatLng(lat, lon);
}

class ExploreMap extends StatelessWidget {
  final List<Json> places;
  final Json? selected;
  final ValueChanged<Json> select;

  const ExploreMap({
    super.key,
    required this.places,
    required this.selected,
    required this.select,
  });

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    final markers = [
      for (final place in places)
        if (placePoint(place) case final point?) (place, point),
    ];
    return SizedBox(
      height: (MediaQuery.sizeOf(context).height * .45).clamp(260, 430),
      child: ClipRRect(
        borderRadius: BorderRadius.circular(20),
        child: FlutterMap(
          key: ValueKey(selected?['id']),
          options: MapOptions(
            initialCenter:
                (selected == null ? null : placePoint(selected!)) ??
                markers.firstOrNull?.$2 ??
                const LatLng(16.059, 108.224),
            initialZoom: 14,
            backgroundColor: colors.primaryContainer,
          ),
          children: [
            TileLayer(
              urlTemplate: AppConfig.mapTileUrl,
              userAgentPackageName: 'vn.plantravel.plantravel_mobile',
            ),
            MarkerLayer(
              markers: [
                for (final (place, point) in markers)
                  Marker(
                    point: point,
                    width: 48,
                    height: 48,
                    child: IconButton.filled(
                      tooltip: placeName(place),
                      style: place['id'] == selected?['id']
                          ? null
                          : IconButton.styleFrom(
                              backgroundColor: colors.surfaceContainerLowest,
                              foregroundColor: colors.primary,
                            ),
                      onPressed: () => select(place),
                      icon: const Icon(Icons.location_on_outlined, size: 21),
                    ),
                  ),
              ],
            ),
            RichAttributionWidget(
              attributions: [
                TextSourceAttribution(
                  'OpenStreetMap contributors',
                  onTap: () =>
                      launchUrl(Uri.parse(AppConfig.mapAttributionUrl)),
                ),
                if (AppConfig.geoapifyApiKey.isNotEmpty)
                  TextSourceAttribution(
                    'Geoapify',
                    onTap: () =>
                        launchUrl(Uri.parse('https://www.geoapify.com/')),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
