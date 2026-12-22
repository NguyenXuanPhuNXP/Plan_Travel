import 'package:flutter/material.dart';

import 'api_client.dart';
import 'feature_widgets.dart';
import 'travel_design.dart';

class TripOverview extends StatefulWidget {
  final ApiClient? api;
  final List<Json> trips;
  final bool loading, hasMore;
  final Object? error;
  final int revision;
  final Future<void> Function() refresh, loadMore;
  final Future<void> Function(String?) createPlan;
  final Future<void> Function(Json) openTrip;

  const TripOverview({
    super.key,
    required this.api,
    required this.trips,
    required this.loading,
    required this.hasMore,
    required this.error,
    required this.revision,
    required this.refresh,
    required this.loadMore,
    required this.createPlan,
    required this.openTrip,
  });

  @override
  State<TripOverview> createState() => _TripOverviewState();
}

class _TripOverviewState extends State<TripOverview> {
  String? selectedId;
  int day = 1;
  Future<Json>? detail;
  String? loadedId;

  Json? get selected =>
      widget.trips
          .where((trip) => trip['id'].toString() == selectedId)
          .firstOrNull ??
      widget.trips
          .where((trip) => trip['executionStatus'] == 'active')
          .firstOrNull ??
      widget.trips.firstOrNull;

  @override
  void initState() {
    super.initState();
    loadSelected();
  }

  @override
  void didUpdateWidget(covariant TripOverview oldWidget) {
    super.didUpdateWidget(oldWidget);
    final changed = selected?['id'].toString() != loadedId;
    if (changed) day = 1;
    if (changed || oldWidget.revision != widget.revision) loadSelected();
  }

  void loadSelected() {
    final summary = selected;
    loadedId = summary?['id'].toString();
    final api = widget.api;
    detail = summary == null
        ? null
        : api == null
        ? Future.value(summary)
        : api
              .request('GET', '/itineraries/$loadedId')
              .then((value) => value as Json);
  }

  Future<void> openSelected(Json summary) async {
    await widget.openTrip(summary);
    if (mounted) setState(loadSelected);
  }

  @override
  Widget build(BuildContext context) {
    final summary = selected;
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    return RefreshIndicator(
      onRefresh: widget.refresh,
      child: ListView(
        key: const PageStorageKey('trips'),
        padding: pageInset,
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          if (widget.loading && summary == null)
            const LinearProgressIndicator(),
          if (widget.error != null)
            ListTile(
              title: const Text('Chưa tải được chuyến đi.'),
              trailing: TextButton(
                onPressed: widget.loading ? null : widget.refresh,
                child: const Text('Thử lại'),
              ),
            ),
          if (summary != null) ...[
            PlanCover(summary, onTap: () => openSelected(summary)),
            const SizedBox(height: 12),
            FutureBuilder<Json>(
              key: ValueKey(loadedId),
              future: detail,
              builder: (context, snapshot) {
                if (snapshot.hasError) {
                  return ListTile(
                    title: const Text('Chưa tải được lịch trình.'),
                    trailing: TextButton(
                      onPressed: () => setState(loadSelected),
                      child: const Text('Thử lại'),
                    ),
                  );
                }
                if (!snapshot.hasData) return const LinearProgressIndicator();
                final trip = {...summary, ...snapshot.data!};
                final stops = records(trip['items']);
                final days = tripDays(trip, stops);
                final selectedDay = day.clamp(1, days);
                final date = tripDayDate(trip, selectedDay);
                final visible = stops.where(
                  (stop) => stopDay(stop) == selectedDay,
                );
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    DaySelector(
                      trip: trip,
                      days: days,
                      selected: selectedDay,
                      onChanged: (value) => setState(() => day = value),
                    ),
                    const SizedBox(height: 14),
                    TravelLabel(
                      date == null
                          ? 'Lịch trình'
                          : 'Lịch trình  /  ${shortDate(date)}',
                    ),
                    const SizedBox(height: 2),
                    Text(
                      'Lịch trình ngày $selectedDay',
                      style: theme.textTheme.titleLarge,
                    ),
                    const SizedBox(height: 12),
                    if (visible.isEmpty)
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 8),
                        child: Text(
                          'Ngày này chưa có điểm dừng.',
                          style: TextStyle(color: colors.onSurfaceVariant),
                        ),
                      ),
                    for (final stop in visible)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Row(
                          children: [
                            if (stopTime(stop).isNotEmpty)
                              SizedBox(
                                width: 50,
                                child: Text(
                                  stopTime(stop),
                                  style: theme.textTheme.titleSmall,
                                ),
                              ),
                            Container(
                              width: 9,
                              height: 9,
                              decoration: const BoxDecoration(
                                color: Color(0xff5e9382),
                                shape: BoxShape.circle,
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Card(
                                child: Padding(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 11,
                                    vertical: 10,
                                  ),
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        stopName(stop),
                                        style: theme.textTheme.titleSmall,
                                      ),
                                      if ((stop['note'] ?? '')
                                          .toString()
                                          .trim()
                                          .isNotEmpty)
                                        Text(
                                          stop['note'].toString().replaceAll(
                                            RegExp(r'\[DAY:\d+\]\s*'),
                                            '',
                                          ),
                                          style: theme.textTheme.bodySmall
                                              ?.copyWith(
                                                color: colors.onSurfaceVariant,
                                              ),
                                        ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                  ],
                );
              },
            ),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              onPressed: () => openSelected(summary),
              icon: const Icon(Icons.route_outlined, size: 18),
              label: const Text('Mở hành trình'),
            ),
            if (widget.trips.length > 1) ...[
              const SizedBox(height: 12),
              Text('Chuyến đi khác', style: theme.textTheme.titleMedium),
              const SizedBox(height: 6),
              for (final trip in widget.trips.where(
                (trip) => trip['id'] != summary['id'],
              ))
                ListTile(
                  leading: const Icon(Icons.luggage_outlined),
                  title: Text(trip['name']?.toString() ?? 'Chuyến đi'),
                  subtitle: Text(trip['destination']?.toString() ?? ''),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => setState(() {
                    selectedId = trip['id'].toString();
                    day = 1;
                    loadSelected();
                  }),
                ),
            ],
          ],
          if (widget.hasMore)
            TextButton(
              onPressed: widget.loading ? null : widget.loadMore,
              child: const Text('Xem thêm chuyến đi'),
            ),
          if (summary == null && !widget.loading && widget.error == null) ...[
            Text('Chưa có chuyến đi', style: theme.textTheme.titleLarge),
            const SizedBox(height: 8),
            const Text('Lập kế hoạch để sắp xếp các điểm bạn muốn ghé.'),
          ],
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: () async {
              await widget.createPlan(null);
              if (mounted) setState(loadSelected);
            },
            icon: const Icon(Icons.add),
            label: const Text('Lập kế hoạch'),
          ),
        ],
      ),
    );
  }
}
