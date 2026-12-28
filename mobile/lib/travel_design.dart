import 'package:flutter/material.dart';

import 'api_client.dart';
import 'feature_widgets.dart' show imageAddress;
import 'travel_cover.dart';
import 'web_destinations.dart';

const pageInset = EdgeInsets.fromLTRB(24, 4, 24, 24);

class TravelBackButton extends StatelessWidget {
  const TravelBackButton({super.key});

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(left: 24),
    child: Center(
      child: IconButton.filledTonal(
        tooltip: 'Quay lại',
        style: IconButton.styleFrom(
          backgroundColor: Theme.of(context).colorScheme.surfaceContainerLowest,
        ),
        onPressed: () => Navigator.maybePop(context),
        icon: const Icon(Icons.chevron_left, size: 21),
      ),
    ),
  );
}

class TravelLabel extends StatelessWidget {
  final String text;
  final Color? color;
  const TravelLabel(this.text, {super.key, this.color});

  @override
  Widget build(BuildContext context) => Text(
    text.toUpperCase(),
    style: TextStyle(
      fontSize: 10,
      fontWeight: FontWeight.w800,
      letterSpacing: 1.35,
      color: color,
    ),
  );
}

class TravelBadge extends StatelessWidget {
  final String text;
  final bool warm;
  const TravelBadge(this.text, {super.key, this.warm = false});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final colors = theme.colorScheme;
    final peach = warm && theme.brightness == Brightness.light;
    return DecoratedBox(
      decoration: BoxDecoration(
        color: peach ? const Color(0xfff9e4da) : colors.primaryContainer,
        borderRadius: BorderRadius.circular(24),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        child: Text(
          text,
          style: TextStyle(
            fontSize: 10,
            fontWeight: FontWeight.w700,
            color: peach ? const Color(0xff8c3c28) : colors.onPrimaryContainer,
          ),
        ),
      ),
    );
  }
}

class TravelAvatar extends StatelessWidget {
  final String? image;
  final String name;
  final double radius;
  const TravelAvatar(this.name, {super.key, this.image, this.radius = 13});

  @override
  Widget build(BuildContext context) {
    final colors = Theme.of(context).colorScheme;
    return CircleAvatar(
      radius: radius,
      backgroundColor: colors.primaryContainer,
      foregroundColor: colors.onPrimaryContainer,
      foregroundImage: image == null ? null : NetworkImage(image!),
      onForegroundImageError: image == null ? null : (_, _) {},
      child: Text(
        name.trim().isEmpty ? '?' : name.trim().characters.first.toUpperCase(),
        style: TextStyle(fontSize: radius * .72, fontWeight: FontWeight.w700),
      ),
    );
  }
}

String placeName(Json place) => place['name']?.toString() ?? 'Địa điểm';
String placeArea(Json place) =>
    [place['district'], place['city'] ?? place['region'] ?? place['province']]
        .whereType<String>()
        .where((value) => value.trim().isNotEmpty)
        .toSet()
        .join(' · ');
String? placeAsset(Json place) {
  final name = normalizeDestination(placeName(place));
  if (name.contains('dieu khac cham') || name.contains('cham sculpture')) {
    return 'assets/cham.jpg';
  }
  if (name.contains('my khe')) return 'assets/my-khe.jpg';
  return null;
}

class TravelPhoto extends StatelessWidget {
  final String? asset, url;
  final double height;
  final double width;
  final IconData placeholder;
  const TravelPhoto({
    super.key,
    this.asset,
    this.url,
    required this.height,
    this.width = double.infinity,
    this.placeholder = Icons.landscape_outlined,
  });

  @override
  Widget build(BuildContext context) {
    final fallback = asset == null
        ? ColoredBox(
            color: Theme.of(context).colorScheme.primaryContainer,
            child: Center(
              child: Icon(
                placeholder,
                color: Theme.of(context).colorScheme.onPrimaryContainer,
              ),
            ),
          )
        : Image.asset(asset!, fit: BoxFit.cover, excludeFromSemantics: true);
    return SizedBox(
      height: height,
      width: width,
      child: url == null
          ? fallback
          : Image.network(
              url!,
              fit: BoxFit.cover,
              excludeFromSemantics: true,
              errorBuilder: (_, _, _) => fallback,
            ),
    );
  }
}

DateTime? tripDayDate(Json trip, int day) {
  final start = DateTime.tryParse('${trip['startDate'] ?? ''}');
  if (start == null) return null;
  final localDate = start.isUtc ? start.add(const Duration(hours: 7)) : start;
  return DateTime(localDate.year, localDate.month, localDate.day + day - 1);
}

String shortDate(DateTime date) =>
    '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}';

int stopDay(Json stop) => int.tryParse('${stop['day']}') ?? 1;

int tripDays(Json trip, [List<Json> stops = const []]) {
  var days = int.tryParse('${trip['totalDays']}') ?? 1;
  final start = tripDayDate(trip, 1);
  final end = tripDayDate({'startDate': trip['endDate']}, 1);
  if (start != null && end != null) {
    final span =
        DateTime.utc(
          end.year,
          end.month,
          end.day,
        ).difference(DateTime.utc(start.year, start.month, start.day)).inDays +
        1;
    if (span > days) days = span;
  }
  for (final stop in stops) {
    if (stopDay(stop) > days) days = stopDay(stop);
  }
  return days.clamp(1, 366);
}

String tripDates(Json trip) {
  final start = tripDayDate(trip, 1);
  final end =
      tripDayDate({'startDate': trip['endDate']}, 1) ??
      tripDayDate(trip, tripDays(trip));
  if (start == null || end == null) return '';
  if (start == end) return shortDate(start);
  return start.month == end.month && start.year == end.year
      ? '${shortDate(start).substring(0, 2)}–${shortDate(end)}'
      : '${shortDate(start)}–${shortDate(end)}';
}

String stopName(Json stop) =>
    (stop['name'] ??
            stop['location']?['name'] ??
            stop['customName'] ??
            'Điểm dừng')
        .toString();

String stopTime(Json stop) {
  final value = (stop['startTime'] ?? stop['plannedStartTime'])?.toString();
  if (value == null) return '';
  if (RegExp(r'^\d{2}:\d{2}').hasMatch(value)) return value.substring(0, 5);
  final parsed = DateTime.tryParse(value);
  if (parsed == null) return '';
  final time = parsed.isUtc ? parsed.add(const Duration(hours: 7)) : parsed;
  return '${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}';
}

class DaySelector extends StatelessWidget {
  final Json trip;
  final int days;
  final int? selected;
  final ValueChanged<int>? onChanged;
  const DaySelector({
    super.key,
    required this.trip,
    required this.days,
    required this.selected,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) => LayoutBuilder(
    builder: (context, constraints) {
      final count = days <= 3 ? days : 3;
      final width = (constraints.maxWidth - (count - 1) * 8) / count;
      final colors = Theme.of(context).colorScheme;
      return SingleChildScrollView(
        key: ValueKey(trip['id']),
        scrollDirection: Axis.horizontal,
        child: Row(
          children: [
            for (var day = 1; day <= days; day++) ...[
              if (day > 1) const SizedBox(width: 8),
              SizedBox(
                width: width,
                child: Semantics(
                  selected: selected == day,
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size(0, 56),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 2,
                        vertical: 8,
                      ),
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(13),
                      ),
                      backgroundColor: day == selected
                          ? colors.primary
                          : colors.surfaceContainerLowest,
                      foregroundColor: day == selected
                          ? colors.onPrimary
                          : colors.onSurface,
                      side: BorderSide(
                        color: day == selected
                            ? colors.primary
                            : colors.outlineVariant,
                      ),
                    ),
                    onPressed: onChanged == null ? null : () => onChanged!(day),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          'Ngày $day',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        if (tripDayDate(trip, day) case final date?)
                          Text(
                            shortDate(date),
                            style: const TextStyle(fontSize: 10),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
      );
    },
  );
}

class PlanCover extends StatelessWidget {
  final Json trip;
  final VoidCallback? onTap;
  const PlanCover(this.trip, {super.key, this.onTap});

  @override
  Widget build(BuildContext context) => TravelCover(
    image: destinationCover(trip['destination']?.toString()),
    minHeight: 160,
    onTap: onTap,
    child: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const TravelLabel('Chuyến đi của tôi', color: Color(0xfff9e4da)),
        const SizedBox(height: 4),
        Text(
          trip['name']?.toString() ?? 'Chuyến đi',
          style: Theme.of(context).textTheme.headlineSmall
              ?.copyWith(color: Colors.white),
        ),
        const SizedBox(height: 4),
        Text(
          [
            tripDates(trip),
            trip['destination']?.toString() ?? '',
          ].where((value) => value.isNotEmpty).join(' · '),
          style: const TextStyle(fontSize: 10),
        ),
      ],
    ),
  );
}

String? placeImage(ApiClient? api, Json place) => api == null
    ? null
    : imageAddress(api, place['imageUrl'] ?? place['image_url']);
