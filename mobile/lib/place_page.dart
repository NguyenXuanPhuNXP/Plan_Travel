import 'package:flutter/material.dart';

import 'api_client.dart';
import 'feature_widgets.dart' show imageAddress;
import 'travel_design.dart';

class PlacePage extends StatelessWidget {
  final Json place;
  final ApiClient? api;
  final ValueNotifier<Map<String, Json>> saved;
  final Future<void> Function(Json) toggleSaved;
  final List<Json> trips;
  final Future<void> Function() onTripChanged;
  final Future<void> Function(String?) createPlan;

  const PlacePage({
    super.key,
    required this.place,
    required this.api,
    required this.saved,
    required this.toggleSaved,
    required this.trips,
    required this.onTripChanged,
    required this.createPlan,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final id = place['id']?.toString();
    final address = place['address']?.toString().trim();
    final area = placeArea(place);
    final category = place['categoryLabel'] ?? place['category'];
    return Scaffold(
      appBar: AppBar(
        leadingWidth: 68,
        leading: const TravelBackButton(),
        titleSpacing: 10,
        title: const Text('Địa điểm'),
        actionsPadding: const EdgeInsets.only(right: 20),
        actions: [
          if (id != null)
            ValueListenableBuilder(
              valueListenable: saved,
              builder: (context, entries, _) => IconButton.filledTonal(
                tooltip: entries.containsKey(id)
                    ? 'Bỏ lưu địa điểm'
                    : 'Lưu địa điểm',
                onPressed: () => toggleSaved(place),
                icon: Icon(
                  entries.containsKey(id)
                      ? Icons.favorite
                      : Icons.favorite_border,
                ),
              ),
            ),
        ],
      ),
      body: ListView(
        padding: pageInset,
        children: [
          _PlaceGallery(place: place, api: api),
          const SizedBox(height: 14),
          if (category != null || area.isNotEmpty)
            TravelLabel(
              [
                category,
                if (area.isNotEmpty) area,
              ].whereType<String>().join('  /  '),
            ),
          const SizedBox(height: 5),
          Text(
            placeName(place),
            style: theme.textTheme.headlineMedium?.copyWith(
              fontSize: 27,
              letterSpacing: -.6,
            ),
          ),
          if (place['rating'] is num || place['indoor'] == true) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 10,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (place['rating'] case final num rating)
                  Text(
                    '★  ${rating.toStringAsFixed(1).replaceFirst('.', ',')}',
                    style: theme.textTheme.titleSmall,
                  ),
                if (place['indoor'] == true) const TravelBadge('Trong nhà'),
              ],
            ),
          ],
          if (address?.isNotEmpty == true ||
              area.isNotEmpty ||
              place['openingHours'] != null) ...[
            const SizedBox(height: 14),
            Card(
              child: Column(
                children: [
                  if (place['openingHours'] case final String hours)
                    ListTile(
                      dense: true,
                      leading: const Icon(Icons.schedule_outlined),
                      title: Text(hours, style: theme.textTheme.titleSmall),
                    ),
                  if (address?.isNotEmpty == true || area.isNotEmpty)
                    ListTile(
                      dense: true,
                      leading: const Icon(Icons.place_outlined),
                      title: Text(
                        address?.isNotEmpty == true ? address! : area,
                        style: theme.textTheme.titleSmall,
                      ),
                      subtitle: area.isNotEmpty && address?.isNotEmpty == true
                          ? Text(area)
                          : null,
                    ),
                ],
              ),
            ),
          ],
          if (place['description'] case final String description
              when description.trim().isNotEmpty) ...[
            const SizedBox(height: 14),
            Text('Giới thiệu', style: theme.textTheme.titleMedium),
            const SizedBox(height: 4),
            Text(description, style: TextStyle(color: colors.onSurfaceVariant)),
          ],
        ],
      ),
      bottomNavigationBar: Material(
        color: colors.surfaceContainerLowest,
        child: SafeArea(
          minimum: const EdgeInsets.fromLTRB(24, 8, 24, 8),
          child: FilledButton.icon(
            onPressed: api == null || id == null
                ? () => createPlan(placeName(place))
                : () async {
                    final added = await showModalBottomSheet<bool>(
                      context: context,
                      isScrollControlled: true,
                      useSafeArea: true,
                      showDragHandle: true,
                      barrierColor: const Color(0x76123834),
                      builder: (_) =>
                          _AddPlaceSheet(api: api!, place: place, trips: trips),
                    );
                    if (added != true || !context.mounted) return;
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('Đã thêm địa điểm vào chuyến đi.'),
                      ),
                    );
                    await onTripChanged();
                  },
            icon: const Icon(Icons.add, size: 18),
            label: Text(
              api == null || id == null
                  ? 'Lập kế hoạch tại đây'
                  : 'Thêm vào chuyến đi',
            ),
          ),
        ),
      ),
    );
  }
}

class _PlaceGallery extends StatefulWidget {
  final Json place;
  final ApiClient? api;
  const _PlaceGallery({required this.place, required this.api});

  @override
  State<_PlaceGallery> createState() => _PlaceGalleryState();
}

class _PlaceGalleryState extends State<_PlaceGallery> {
  int index = 0;

  @override
  Widget build(BuildContext context) {
    final asset = placeAsset(widget.place);
    final api = widget.api;
    final urls = <String>{
      if (asset == null)
        if (placeImage(api, widget.place) case final String image) image,
      if (api != null && widget.place['galleryImages'] is List)
        for (final image in widget.place['galleryImages'] as List)
          if (imageAddress(api, image) case final String url) url,
    }.toList();
    final photos = [
      if (asset != null) TravelPhoto(asset: asset, height: 285),
      for (final url in urls) TravelPhoto(url: url, height: 285),
    ];
    return ClipRRect(
      borderRadius: BorderRadius.circular(20),
      child: SizedBox(
        height: 285,
        child: photos.isEmpty
            ? const TravelPhoto(height: 285, placeholder: Icons.place_outlined)
            : Stack(
                fit: StackFit.expand,
                children: [
                  PageView(
                    onPageChanged: (value) => setState(() => index = value),
                    children: photos,
                  ),
                  Positioned(
                    right: 18,
                    bottom: 18,
                    child: TravelBadge('${index + 1} / ${photos.length}'),
                  ),
                ],
              ),
      ),
    );
  }
}

class _AddPlaceSheet extends StatefulWidget {
  final ApiClient api;
  final Json place;
  final List<Json> trips;
  const _AddPlaceSheet({
    required this.api,
    required this.place,
    required this.trips,
  });

  @override
  State<_AddPlaceSheet> createState() => _AddPlaceSheetState();
}

class _AddPlaceSheetState extends State<_AddPlaceSheet> {
  List<Json> editable = [];
  Json? trip;
  int? day;
  bool busy = false, loading = true;
  Object? error;

  @override
  void initState() {
    super.initState();
    load();
  }

  Future<void> load() async {
    setState(() {
      loading = true;
      error = null;
    });
    try {
      final choices = <Json>[];
      String? cursor;
      do {
        final query = Uri(queryParameters: {'limit': '50', 'cursor': ?cursor})
            .query;
        final page = await widget.api.request(
          'GET',
          '/itineraries/summary?$query',
        ) as Json;
        choices.addAll(
          (page['items'] as List).cast<Json>().where(
            (item) => item['canEdit'] == true,
          ),
        );
        cursor = page['nextCursor']?.toString();
      } while (mounted && cursor != null);
      if (!mounted) return;
      final preferred = widget.trips.firstOrNull?['id'];
      setState(() {
        editable = choices;
        trip =
            editable.where((item) => item['id'] == preferred).firstOrNull ??
            editable.firstOrNull;
        day = null;
      });
    } catch (failure) {
      if (mounted) setState(() => error = failure);
    } finally {
      if (mounted) setState(() => loading = false);
    }
  }

  Future<void> submit() async {
    if (busy || trip == null || day == null) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.api.request(
        'POST',
        '/itineraries/${trip!['id']}/items',
        body: {
          'locationId': widget.place['id'],
          'day': day,
          'confirmedPlace': true,
        },
      );
      if (mounted) Navigator.pop(context, true);
    } catch (failure) {
      if (mounted) setState(() => error = failure);
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final selected = trip;
    final date = selected != null && day != null
        ? tripDayDate(selected, day!)
        : null;
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 0, 24, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const TravelLabel('Lưu vào lịch trình'),
                      Text(
                        'Thêm địa điểm',
                        style: theme.textTheme.headlineSmall,
                      ),
                      const SizedBox(height: 4),
                      Text(
                        placeName(widget.place),
                        style: TextStyle(color: colors.onSurfaceVariant),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  onPressed: busy ? null : () => Navigator.pop(context),
                  tooltip: 'Đóng',
                  icon: const Icon(Icons.close),
                ),
              ],
            ),
            const SizedBox(height: 12),
            if (loading) const LinearProgressIndicator(),
            if (error != null) ...[
              Text(error.toString(), style: TextStyle(color: colors.error)),
              const SizedBox(height: 8),
              if (selected == null)
                OutlinedButton(
                  onPressed: loading ? null : load,
                  child: const Text('Thử lại'),
                ),
            ],
            if (!loading && error == null && selected == null)
              const Text(
                'Bạn chưa có chuyến đi có quyền chỉnh sửa. Hãy tạo một chuyến đi trước.',
              ),
            if (selected != null) ...[
              Text('Chuyến đi', style: theme.textTheme.titleSmall),
              const SizedBox(height: 4),
              Card(
                child: DropdownButtonHideUnderline(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 10,
                      vertical: 4,
                    ),
                    child: DropdownButton<String>(
                      itemHeight: null,
                      value: selected['id'].toString(),
                      isExpanded: true,
                      icon: Icon(
                        editable.length == 1 ? Icons.check : Icons.expand_more,
                      ),
                      items: [
                        for (final choice in editable)
                          DropdownMenuItem(
                            value: choice['id'].toString(),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(vertical: 8),
                              child: Row(
                                children: [
                                  const CircleAvatar(
                                    radius: 17,
                                    child: Icon(
                                      Icons.luggage_outlined,
                                      size: 18,
                                    ),
                                  ),
                                  const SizedBox(width: 9),
                                  Expanded(
                                    child: Column(
                                      mainAxisSize: MainAxisSize.min,
                                      mainAxisAlignment:
                                          MainAxisAlignment.center,
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Text(
                                          choice['name'].toString(),
                                          maxLines: 1,
                                          overflow: TextOverflow.ellipsis,
                                          style: theme.textTheme.titleSmall,
                                        ),
                                        if (tripDates(choice).isNotEmpty)
                                          Text(
                                            tripDates(choice),
                                            style: theme.textTheme.bodySmall,
                                          ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                      ],
                      onChanged: busy || editable.length == 1
                          ? null
                          : (id) => setState(() {
                              trip = editable.firstWhere(
                                (item) => item['id'].toString() == id,
                              );
                              day = null;
                              error = null;
                            }),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 10),
              Text('Thêm vào ngày', style: theme.textTheme.titleSmall),
              const SizedBox(height: 5),
              DaySelector(
                trip: selected,
                days: tripDays({
                  'totalDays': selected['totalDays'] ?? tripDays(selected),
                }),
                selected: day,
                onChanged: busy
                    ? null
                    : (value) => setState(() {
                        day = value;
                        error = null;
                      }),
              ),
              const SizedBox(height: 8),
              Text(
                day == null
                    ? 'Chọn một ngày để tiếp tục.'
                    : 'Ngày $day${date == null ? '' : ' · ${shortDate(date)}'} đã được chọn',
                style: theme.textTheme.bodySmall,
              ),
              const SizedBox(height: 10),
              FilledButton(
                onPressed: busy || day == null ? null : submit,
                child: Text(busy ? 'Đang lưu…' : 'Xác nhận'),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
