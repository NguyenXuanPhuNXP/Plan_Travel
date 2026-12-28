import 'dart:async';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import 'api_client.dart';
import 'brand_logo.dart';
import 'explore_map.dart';
import 'feature_widgets.dart';
import 'place_page.dart';
import 'travel_design.dart';
import 'travel_cover.dart';
import 'trip_overview.dart';
import 'web_destinations.dart';
import 'web_feature_page.dart';

class TravelHome extends StatefulWidget {
  final Json? user;
  final ApiClient? api;
  final List<Json> trips;
  final bool loading, hasMore;
  final Object? error;
  final Future<void> Function() refresh, loadMore, logout;
  final Future<void> Function(String? destination) createPlan;
  final Future<void> Function(Json trip) openTrip;

  const TravelHome({
    super.key,
    required this.user,
    this.api,
    required this.trips,
    required this.loading,
    required this.hasMore,
    required this.error,
    required this.refresh,
    required this.loadMore,
    required this.logout,
    required this.createPlan,
    required this.openTrip,
  });

  @override
  State<TravelHome> createState() => _TravelHomeState();
}

class _TravelHomeState extends State<TravelHome> {
  int tab = 0, category = 0, request = 0, savedRevision = 0, tripRevision = 0;
  String query = '';
  bool visitedTrips = false, visitedFeed = false;
  final search = TextEditingController();
  Timer? searchDelay;
  final saved = ValueNotifier<Map<String, Json>>({});
  final saving = <String>{};
  bool map = false, loadingPlaces = false, loadingSaved = false;
  Object? placeError, savedError;
  List<Json> places = [];
  Json? selection, weather;
  Future<void>? weatherLoad;

  @override
  void initState() {
    super.initState();
    loadPlaces();
    loadSaved();
    weatherLoad = loadWeather();
  }

  @override
  void dispose() {
    searchDelay?.cancel();
    search.dispose();
    saved.dispose();
    super.dispose();
  }

  Future<void> refreshTrips() async {
    await widget.refresh();
    if (mounted) setState(() => tripRevision++);
  }

  Future<void> loadPlaces() async {
    searchDelay?.cancel();
    final api = widget.api;
    if (api == null) return;
    final current = ++request;
    setState(() {
      loadingPlaces = true;
      placeError = null;
    });
    try {
      final filters = Uri(
        queryParameters: {
          'region': query.isEmpty ? 'Đà Nẵng' : query,
          'limit': query.isEmpty ? '100' : '30',
        },
      ).query;
      final result = records(
        await api.request('GET', '/locations?$filters', authenticated: false),
      );
      if (!mounted || current != request) return;
      if (query.isEmpty) {
        result.sort(
          (a, b) => (placeAsset(a) == 'assets/cham.jpg' ? 0 : 1).compareTo(
            placeAsset(b) == 'assets/cham.jpg' ? 0 : 1,
          ),
        );
      }
      setState(() {
        places = result;
        selection = null;
      });
    } catch (error) {
      if (mounted && current == request) setState(() => placeError = error);
    } finally {
      if (mounted && current == request) setState(() => loadingPlaces = false);
    }
  }

  Future<void> loadWeather() async {
    final api = widget.api;
    if (api == null) return;
    try {
      final observation = await api.request(
        'GET',
        '/weather?lat=16.059&lon=108.224',
        authenticated: false,
      ) as Json;
      if (mounted) setState(() => weather = observation);
    } catch (_) {
      if (mounted) setState(() => weather = null);
    }
  }

  Future<void> loadSaved() async {
    final api = widget.api;
    if (api == null) return;
    final current = ++savedRevision;
    setState(() {
      loadingSaved = true;
      savedError = null;
    });
    try {
      final places = records(await api.request('GET', '/locations/saved'));
      if (mounted && current == savedRevision) {
        saved.value = {
          for (final place in places) place['id'].toString(): place,
        };
      }
    } catch (error) {
      if (mounted && current == savedRevision) {
        setState(() => savedError = error);
      }
    } finally {
      if (mounted && current == savedRevision) {
        setState(() => loadingSaved = false);
      }
    }
  }

  Future<void> toggleSaved(Json place) async {
    final api = widget.api;
    final id = place['id']?.toString();
    if (api == null || id == null || !saving.add(id)) return;
    final removing = saved.value.containsKey(id);
    try {
      await api.request(removing ? 'DELETE' : 'POST', '/locations/$id/save');
      if (!mounted) return;
      savedRevision++;
      final updated = {
        if (!removing) id: place,
        for (final entry in saved.value.entries)
          if (entry.key != id) entry.key: entry.value,
      };
      saved.value = updated;
      setState(() => loadingSaved = false);
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(context)
            .showSnackBar(SnackBar(content: Text(error.toString())));
      }
    } finally {
      saving.remove(id);
    }
  }

  void openFeature(WebFeature feature) => Navigator.push(
    context,
    MaterialPageRoute<void>(
      builder: (_) => WebFeaturePage(
        feature: feature,
        api: widget.api,
        onTripChanged: refreshTrips,
      ),
    ),
  );

  void openPlace(Json place) => Navigator.push(
    context,
    MaterialPageRoute<void>(
      builder: (_) => PlacePage(
        place: place,
        api: widget.api,
        saved: saved,
        toggleSaved: toggleSaved,
        trips: widget.trips,
        onTripChanged: refreshTrips,
        createPlan: widget.createPlan,
      ),
    ),
  );

  Widget menu() => Drawer(
    child: SafeArea(
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: BrandLogo(width: 210),
          ),
          ListTile(
            leading: const Icon(Icons.add),
            title: const Text('Lập kế hoạch thủ công'),
            onTap: () {
              Navigator.pop(context);
              widget.createPlan(null);
            },
          ),
          for (final feature in WebFeature.values.where(
            (value) => value != WebFeature.community,
          ))
            ListTile(
              leading: Icon(feature.icon),
              title: Text(feature.title),
              onTap: () {
                Navigator.pop(context);
                openFeature(feature);
              },
            ),
          const Divider(),
          ListTile(
            leading: const Icon(Icons.photo_library_outlined),
            title: const Text('Nguồn ảnh điểm đến'),
            onTap: () {
              Navigator.pop(context);
              Navigator.push(
                context,
                MaterialPageRoute<void>(
                  builder: (_) => const ImageCreditsPage(),
                ),
              );
            },
          ),
          ListTile(
            leading: const Icon(Icons.logout_outlined),
            title: const Text('Đăng xuất'),
            onTap: () {
              Navigator.pop(context);
              widget.logout();
            },
          ),
        ],
      ),
    ),
  );

  bool matchesCategory(Json place) {
    final type = normalizeDestination('${place['category']} ${place['tags']}');
    final food = RegExp(r'food|restaurant|cafe|catering|an uong|am thuc')
        .hasMatch(type);
    return switch (category) {
      1 => food,
      2 =>
        RegExp(r'check.?in|viewpoint|beach|photo|bai bien|nature')
                .hasMatch(type) ||
            placeAsset(place) == 'assets/my-khe.jpg',
      _ => !food,
    };
  }

  Widget placeCard(Json place, {bool compact = false, Widget? action}) {
    final theme = Theme.of(context);
    final asset = placeAsset(place);
    final photo = TravelPhoto(
      asset: asset,
      url: asset == null ? placeImage(widget.api, place) : null,
      height: compact ? 68 : 144,
      width: compact ? 68 : double.infinity,
      placeholder: Icons.place_outlined,
    );
    final title = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (!compact)
          TravelLabel(
            [place['categoryLabel'] ?? place['category'], placeArea(place)]
                .whereType<String>()
                .where((value) => value.isNotEmpty)
                .join('  /  '),
          ),
        Text(
          placeName(place),
          style: compact
              ? theme.textTheme.titleSmall
              : theme.textTheme.titleMedium,
        ),
        const SizedBox(height: 2),
        Text(
          [
            if (place['rating'] case final num rating)
              '★ ${rating.toStringAsFixed(1).replaceFirst('.', ',')}',
            if (compact && placeArea(place).isNotEmpty) placeArea(place),
            if (place['indoor'] == true) 'Trong nhà',
          ].join(' · '),
          style: theme.textTheme.bodySmall?.copyWith(
            color: theme.colorScheme.onSurfaceVariant,
          ),
        ),
      ],
    );
    return Card(
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(compact ? 16 : 20),
        side: BorderSide(color: theme.colorScheme.outlineVariant),
      ),
      child: InkWell(
        onTap: () => openPlace(place),
        child: compact
            ? Padding(
                padding: const EdgeInsets.all(8),
                child: Row(
                  children: [
                    ClipRRect(
                      borderRadius: BorderRadius.circular(12),
                      child: photo,
                    ),
                    const SizedBox(width: 10),
                    Expanded(child: title),
                    action ??
                        const Padding(
                          padding: EdgeInsets.all(6),
                          child: Icon(Icons.arrow_forward, size: 18),
                        ),
                  ],
                ),
              )
            : Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  photo,
                  Padding(
                    padding: const EdgeInsets.fromLTRB(13, 9, 13, 17),
                    child: title,
                  ),
                ],
              ),
      ),
    );
  }

  Widget explore() {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final visible = places.where(matchesCategory).toList();
    final markers = visible
        .where((place) => placePoint(place) != null)
        .toList();
    final selected = markers.contains(selection)
        ? selection
        : markers.firstOrNull;
    final mapArea = selected == null
        ? ''
        : placeArea(selected).replaceAll(' · ', ', ');
    final destinations = webDestinations.where(
      (destination) => normalizeDestination(
        '${destination.name} ${destination.area} ${destination.type}',
      ).contains(normalizeDestination(query)),
    );
    return RefreshIndicator(
      onRefresh: () async {
        final future = loadWeather();
        setState(() => weatherLoad = future);
        await Future.wait([loadPlaces(), future]);
      },
      child: ListView(
        key: const PageStorageKey('explore'),
        physics: const AlwaysScrollableScrollPhysics(),
        padding: pageInset,
        children: [
          if (!map && query.isEmpty) ...[
            TravelCover(
              image: 'assets/da-nang.jpg',
              minHeight: 144,
              onTap: () => showDestination(webDestinations.first),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const TravelLabel(
                    'Cẩm nang miền Trung',
                    color: Color(0xfff9e4da),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    'Chạm Đà Nẵng',
                    style: theme.textTheme.headlineMedium?.copyWith(
                      color: Colors.white,
                    ),
                  ),
                  const SizedBox(height: 4),
                  const Text('Từ bờ biển đến những câu chuyện Chăm.'),
                ],
              ),
            ),
            const SizedBox(height: 10),
          ],
          TextField(
            controller: search,
            onChanged: (value) {
              searchDelay?.cancel();
              setState(() {
                query = value.trim();
                request++;
                loadingPlaces = false;
                places = [];
                selection = null;
                placeError = null;
              });
              searchDelay = Timer(
                const Duration(milliseconds: 350),
                loadPlaces,
              );
            },
            onSubmitted: (_) => loadPlaces(),
            textInputAction: TextInputAction.search,
            decoration: InputDecoration(
              isDense: true,
              hintText: 'Bạn muốn đi đâu?',
              prefixIcon: IconButton(
                onPressed: loadPlaces,
                tooltip: 'Tìm địa điểm',
                icon: const Icon(Icons.search, size: 20),
              ),
              suffixIcon: query.isEmpty
                  ? null
                  : IconButton(
                      tooltip: 'Xóa tìm kiếm',
                      onPressed: () {
                        search.clear();
                        setState(() {
                          query = '';
                          places = [];
                        });
                        loadPlaces();
                      },
                      icon: const Icon(Icons.close, size: 18),
                    ),
            ),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              for (final (index, label) in [
                'Tham quan',
                'Ăn uống',
                'Check-in',
              ].indexed) ...[
                if (index > 0) const SizedBox(width: 8),
                Expanded(
                  child: Semantics(
                    selected: category == index,
                    child: OutlinedButton(
                      style: OutlinedButton.styleFrom(
                        padding: const EdgeInsets.symmetric(
                          vertical: 8,
                          horizontal: 1,
                        ),
                        backgroundColor: category == index
                            ? colors.primary
                            : colors.surfaceContainerLowest,
                        foregroundColor: category == index
                            ? colors.onPrimary
                            : colors.onSurface,
                        side: BorderSide(
                          color: category == index
                              ? colors.primary
                              : colors.outlineVariant,
                        ),
                      ),
                      onPressed: () => setState(() {
                        category = index;
                        selection = null;
                      }),
                      child: Text(
                        label,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
          if (!map && query.isEmpty && widget.api != null) ...[
            const SizedBox(height: 10),
            FutureBuilder<void>(
              future: weatherLoad,
              builder: (context, snapshot) => Card(
                color: colors.primaryContainer,
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(15),
                ),
                child: ListTile(
                  dense: true,
                  leading: CircleAvatar(
                    backgroundColor: colors.surfaceContainerLowest,
                    child: const Icon(Icons.wb_sunny_outlined, size: 20),
                  ),
                  title: Text(
                    [
                      'Đà Nẵng',
                      if (weather?['temp'] != null) weather!['temp'],
                    ].join(' · '),
                    style: theme.textTheme.titleSmall,
                  ),
                  subtitle: Text(
                    weather?['condition']?.toString() ??
                        (snapshot.connectionState == ConnectionState.waiting
                            ? 'Đang tải thời tiết'
                            : 'Chưa lấy được thời tiết'),
                  ),
                  trailing: IconButton(
                    tooltip: 'Cập nhật thời tiết',
                    icon: const Icon(Icons.refresh, size: 18),
                    onPressed:
                        snapshot.connectionState == ConnectionState.waiting
                        ? null
                        : () {
                            final future = loadWeather();
                            setState(() => weatherLoad = future);
                          },
                  ),
                ),
              ),
            ),
          ],
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    TravelLabel(map ? 'Bản đồ điểm đến' : 'Đáng ghé'),
                    Text(
                      query.isEmpty
                          ? (map
                                ? (mapArea.isEmpty ? 'Đà Nẵng' : mapArea)
                                : 'Quanh Đà Nẵng')
                          : 'Kết quả tìm kiếm',
                      style: theme.textTheme.titleLarge,
                    ),
                  ],
                ),
              ),
              OutlinedButton.icon(
                onPressed: () => setState(() => map = !map),
                icon: Icon(
                  map ? Icons.format_list_bulleted : Icons.map_outlined,
                  size: 16,
                ),
                label: Text(
                  map ? 'Danh sách' : 'Bản đồ',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (loadingPlaces) const LinearProgressIndicator(),
          if (placeError != null)
            ListTile(
              title: const Text('Chưa tải được địa điểm.'),
              trailing: TextButton(
                onPressed: loadPlaces,
                child: const Text('Thử lại'),
              ),
            ),
          if (map) ...[
            ExploreMap(
              places: markers,
              selected: selected,
              select: (place) => setState(() => selection = place),
            ),
            if (selected != null) ...[
              const SizedBox(height: 10),
              placeCard(selected, compact: true),
            ],
          ] else ...[
            for (final place in query.isEmpty ? visible.take(12) : visible)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: placeCard(place),
              ),
            if (!loadingPlaces &&
                placeError == null &&
                visible.isEmpty &&
                (category != 0 || query.isNotEmpty))
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 10),
                child: Text('Chưa có địa điểm phù hợp.'),
              ),
            if (category == 0 && (query.isNotEmpty || visible.isEmpty)) ...[
              if (destinations.isNotEmpty)
                Text('Điểm đến gợi ý', style: theme.textTheme.titleMedium),
              for (final destination in destinations)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.place_outlined),
                  title: Text(destination.name),
                  subtitle: Text(destination.type),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => showDestination(destination),
                ),
            ],
          ],
        ],
      ),
    );
  }

  Future<void> showDestination(TravelDestination d) async {
    final details = webDestinationDetails[d.name];
    final create = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      useSafeArea: true,
      builder: (context) => SingleChildScrollView(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              ClipRRect(
                borderRadius: BorderRadius.circular(16),
                child: Image.asset(d.image, height: 220, fit: BoxFit.cover),
              ),
              const SizedBox(height: 20),
              Text(
                d.name,
                style: Theme.of(context).textTheme.headlineMedium
                    ?.copyWith(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 8),
              Text('${d.area} · ${d.type}'),
              const SizedBox(height: 16),
              Text(
                details?.description ??
                    'Lên kế hoạch cho chuyến đi của riêng bạn.',
              ),
              for (final place in details?.places ?? <(String, String)>[])
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  leading: const Icon(Icons.place_outlined),
                  title: Text(place.$1),
                  subtitle: Text(place.$2),
                ),
              if (details != null && details.source.isNotEmpty)
                TextButton.icon(
                  onPressed: () async {
                    final opened = await launchUrl(
                      Uri.parse(details.source),
                      mode: LaunchMode.externalApplication,
                    );
                    if (!opened && context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(
                          content: Text('Chưa mở được nguồn tham khảo.'),
                        ),
                      );
                    }
                  },
                  icon: const Icon(Icons.open_in_new, size: 16),
                  label: const Text('Nguồn gợi ý điểm đến'),
                ),
              const SizedBox(height: 24),
              FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Lập kế hoạch tại đây'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(context),
                child: const Text('Để sau'),
              ),
            ],
          ),
        ),
      ),
    );
    if (create == true && mounted) await widget.createPlan(d.name);
  }

  Widget profile() {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final name = widget.user?['fullName']?.toString() ?? 'Du khách';
    final api = widget.api;
    return RefreshIndicator(
      onRefresh: () async => Future.wait([loadSaved(), refreshTrips()]),
      child: ValueListenableBuilder(
        valueListenable: saved,
        builder: (context, entries, _) => ListView(
          key: const PageStorageKey('profile'),
          physics: const AlwaysScrollableScrollPhysics(),
          padding: pageInset,
          children: [
            Material(
              color: travelInk,
              borderRadius: BorderRadius.circular(20),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () => openFeature(WebFeature.profile),
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const TravelLabel(
                        'Hộ chiếu Plan Travel',
                        color: Color(0xffffb398),
                      ),
                      const SizedBox(height: 9),
                      Row(
                        children: [
                          TravelAvatar(
                            name,
                            radius: 30,
                            image: api == null
                                ? null
                                : imageAddress(api, widget.user?['avatarUrl']),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  name,
                                  style: theme.textTheme.titleLarge?.copyWith(
                                    color: Colors.white,
                                    fontWeight: FontWeight.w800,
                                  ),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  widget.user?['email']?.toString() ??
                                      'Tài khoản PlanTravel',
                                  style: theme.textTheme.bodySmall?.copyWith(
                                    color: travelLime,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 9),
                      Wrap(
                        spacing: 7,
                        runSpacing: 6,
                        children: [
                          TravelBadge('${entries.length} nơi đã lưu'),
                          TravelBadge(
                            '${widget.trips.length}${widget.hasMore ? '+' : ''} chuyến đi',
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(height: 13),
            const TravelLabel('Để dành cho lần đi tới'),
            const SizedBox(height: 3),
            Text('Địa điểm đã lưu', style: theme.textTheme.headlineSmall),
            const SizedBox(height: 14),
            if (loadingSaved) const LinearProgressIndicator(),
            if (savedError != null)
              ListTile(
                title: const Text('Chưa tải được địa điểm đã lưu.'),
                trailing: TextButton(
                  onPressed: loadSaved,
                  child: const Text('Thử lại'),
                ),
              ),
            for (final place in entries.values)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: placeCard(
                  place,
                  compact: true,
                  action: IconButton(
                    tooltip: 'Bỏ lưu ${placeName(place)}',
                    onPressed: () => toggleSaved(place),
                    icon: const Icon(Icons.favorite_border, size: 19),
                  ),
                ),
              ),
            if (savedError == null && !loadingSaved)
              DecoratedBox(
                decoration: BoxDecoration(
                  color: colors.primaryContainer,
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Padding(
                  padding: const EdgeInsets.all(13),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Gom cảm hứng cho chuyến sau',
                        style: theme.textTheme.titleSmall,
                      ),
                      const SizedBox(height: 3),
                      Text(
                        'Những địa điểm bạn lưu từ Khám phá sẽ xuất hiện ở đây.',
                        style: theme.textTheme.bodySmall,
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return Scaffold(
      endDrawer: menu(),
      appBar: AppBar(
        automaticallyImplyLeading: false,
        toolbarHeight: 64,
        titleSpacing: 24,
        title: tab == 0
            ? Builder(
                builder: (context) => Tooltip(
                  message: 'Mở menu',
                  child: InkWell(
                    borderRadius: BorderRadius.circular(12),
                    onTap: () => Scaffold.of(context).openEndDrawer(),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(vertical: 4),
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            height: 36,
                            width: 36,
                            decoration: BoxDecoration(
                              color: travelInk,
                              borderRadius: BorderRadius.circular(11),
                            ),
                            child: const Icon(
                              Icons.explore_outlined,
                              color: Color(0xffff8e69),
                              size: 23,
                            ),
                          ),
                          const SizedBox(width: 10),
                          Flexible(
                            child: Text(
                              'plan travel.',
                              style: theme.textTheme.titleLarge?.copyWith(
                                fontWeight: FontWeight.w800,
                                letterSpacing: -1,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              )
            : Text(
                ['Khám phá', 'Chuyến đi', 'Bản tin', 'Hồ sơ'][tab],
                style: theme.textTheme.headlineSmall,
              ),
        actionsPadding: const EdgeInsets.only(right: 20),
        actions: [
          if (tab == 0)
            IconButton.filledTonal(
              tooltip: 'Lập kế hoạch (AI)',
              style: theme.brightness == Brightness.dark
                  ? null
                  : IconButton.styleFrom(
                      backgroundColor: const Color(0xfff9e4da),
                      foregroundColor: colors.onSurface,
                    ),
              icon: const Icon(Icons.auto_awesome_outlined, size: 20),
              onPressed: () => openFeature(WebFeature.ai),
            ),
          if (tab != 0)
            Builder(
              builder: (context) => IconButton.filledTonal(
                tooltip: 'Mở menu',
                icon: const Icon(Icons.explore_outlined, size: 19),
                onPressed: () => Scaffold.of(context).openEndDrawer(),
              ),
            ),
        ],
      ),
      body: SafeArea(
        top: false,
        bottom: false,
        child: Stack(
          fit: StackFit.expand,
          children: [
            Offstage(
              key: const ValueKey('explore-tab'),
              offstage: tab != 0,
              child: explore(),
            ),
            if (visitedTrips)
              Offstage(
                key: const ValueKey('trips-tab'),
                offstage: tab != 1,
                child: TripOverview(
                  api: widget.api,
                  trips: widget.trips,
                  loading: widget.loading,
                  error: widget.error,
                  hasMore: widget.hasMore,
                  refresh: refreshTrips,
                  loadMore: widget.loadMore,
                  createPlan: widget.createPlan,
                  openTrip: widget.openTrip,
                  revision: tripRevision,
                ),
              ),
            if (visitedFeed)
              Offstage(
                key: const ValueKey('feed-tab'),
                offstage: tab != 2,
                child: WebFeaturePage(
                  feature: WebFeature.community,
                  api: widget.api,
                  onTripChanged: refreshTrips,
                  embedded: true,
                ),
              ),
            Offstage(
              key: const ValueKey('profile-tab'),
              offstage: tab != 3,
              child: profile(),
            ),
          ],
        ),
      ),
      bottomNavigationBar: DecoratedBox(
        decoration: BoxDecoration(
          border: Border(top: BorderSide(color: colors.outlineVariant)),
        ),
        child: NavigationBar(
          selectedIndex: tab,
          onDestinationSelected: (value) {
            FocusScope.of(context).unfocus();
            setState(() {
              tab = value;
              visitedTrips |= tab == 1;
              visitedFeed |= tab == 2;
            });
          },
          destinations: const [
            NavigationDestination(
              icon: Icon(Icons.explore_outlined),
              label: 'Khám phá',
            ),
            NavigationDestination(
              icon: Icon(Icons.luggage_outlined),
              label: 'Chuyến đi',
            ),
            NavigationDestination(
              icon: Icon(Icons.article_outlined),
              label: 'Bản tin',
            ),
            NavigationDestination(
              icon: Icon(Icons.person_outline_rounded),
              label: 'Hồ sơ',
            ),
          ],
        ),
      ),
    );
  }
}
