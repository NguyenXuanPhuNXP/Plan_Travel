import 'package:flutter/material.dart';

import 'api_client.dart';
import 'feature_widgets.dart';
import 'travel_cover.dart' show destinationCover;
import 'travel_design.dart';
import 'web_destinations.dart';

class CommunityFeature extends StatefulWidget {
  final ApiClient api;
  final Future<void> Function() onTripChanged;
  const CommunityFeature(this.api, this.onTripChanged, {super.key});
  @override
  State<CommunityFeature> createState() => _CommunityFeatureState();
}

class _CommunityFeatureState extends State<CommunityFeature>
    with FeatureRequest {
  final search = TextEditingController();
  List<Json>? posts;
  String? cursor;
  String filter = '';
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    search.dispose();
    super.dispose();
  }

  Future<void> fetch({bool more = false}) async {
    if (!more) filter = search.text.trim();
    final query = Uri(
      queryParameters: {
        if (filter.isNotEmpty) 'destination': filter,
        if (more) 'before': cursor!,
      },
    ).query;
    final result = await widget.api.request('GET', '/community?$query') as Json;
    posts = [if (more) ...?posts, ...records(result['posts'])];
    cursor = result['nextCursor'] as String?;
  }

  Future<void> load() => run(fetch);

  @override
  Widget build(BuildContext context) => FeatureList(
    refresh: load,
    padding: pageInset,
    busy: busy,
    error: error,
    children: [
      const TravelLabel('Đi cùng cộng đồng'),
      const SizedBox(height: 4),
      Text(
        'Đi đâu cuối tuần?',
        style: Theme.of(context).textTheme.headlineMedium,
      ),
      const SizedBox(height: 5),
      const Text('Lịch trình thật từ những người mê xê dịch.'),
      if (posts?.isNotEmpty == true) ...[
        const SizedBox(height: 12),
        postCard(posts!.first),
        if (records(posts!.first['itinerary']).isNotEmpty) ...[
          const SizedBox(height: 12),
          _ItinerarySuggestion(posts!.first),
        ],
      ],
      const SizedBox(height: 14),
      TextField(
        controller: search,
        textInputAction: TextInputAction.search,
        onSubmitted: (_) => load(),
        decoration: InputDecoration(
          labelText: 'Tìm điểm đến',
          suffixIcon: IconButton(
            onPressed: busy ? null : load,
            tooltip: 'Tìm kiếm',
            icon: const Icon(Icons.search),
          ),
        ),
      ),
      const SizedBox(height: 12),
      OutlinedButton.icon(
        onPressed: busy
            ? null
            : () async {
                final wasPosted = await Navigator.push<bool>(
                  context,
                  MaterialPageRoute(builder: (_) => PublishTrip(widget.api)),
                );
                if (mounted && wasPosted == true) await load();
              },
        icon: const Icon(Icons.edit_outlined),
        label: const Text('Chia sẻ chuyến đi'),
      ),
      if (posts?.isEmpty == true)
        const Padding(
          padding: EdgeInsets.all(16),
          child: Text('Chưa có bài viết phù hợp.'),
        ),
      for (final post in (posts ?? <Json>[]).skip(1))
        Padding(padding: const EdgeInsets.only(top: 12), child: postCard(post)),
      if (cursor != null)
        TextButton(
          onPressed: busy ? null : () => run(() => fetch(more: true)),
          child: const Text('Xem thêm bài viết'),
        ),
    ],
  );
  Widget postCard(Json post) {
    final theme = Theme.of(context);
    final author = post['author']?['name']?.toString() ?? '';
    return Card(
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: BorderSide(color: theme.colorScheme.outlineVariant),
      ),
      child: InkWell(
        onTap: () async {
          await Navigator.push(
            context,
            MaterialPageRoute<void>(
              builder: (_) => CommunityPost(
                widget.api,
                widget.onTripChanged,
                post['id'].toString(),
              ),
            ),
          );
          if (mounted) await load();
        },
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TravelPhoto(
              url: imageAddress(widget.api, post['coverImage']),
              asset: _communityCover(post),
              height: 178,
            ),
            Padding(
              padding: const EdgeInsets.all(13),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _CommunityBadges(post),
                  const SizedBox(height: 6),
                  Text(
                    post['title'].toString(),
                    style: theme.textTheme.titleMedium?.copyWith(fontSize: 17),
                  ),
                  if ((post['content'] ?? '').toString().trim().isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      post['content'].toString(),
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.bodySmall?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                    ),
                  ],
                  const SizedBox(height: 7),
                  Row(
                    children: [
                      TravelAvatar(
                        author,
                        image: imageAddress(
                          widget.api,
                          post['author']?['avatarUrl'],
                        ),
                      ),
                      const SizedBox(width: 7),
                      Expanded(
                        child: Text(
                          [
                            author,
                            "${post['copyCount'] ?? 0} lượt lưu",
                          ].where((text) => text.isNotEmpty).join(' ? '),
                          style: theme.textTheme.bodySmall,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      const Icon(Icons.arrow_forward, size: 17),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class PublishTrip extends StatefulWidget {
  final ApiClient api;
  const PublishTrip(this.api, {super.key});
  @override
  State<PublishTrip> createState() => _PublishTripState();
}

class _PublishTripState extends State<PublishTrip> with FeatureRequest {
  final form = GlobalKey<FormState>();
  final title = TextEditingController(),
      content = TextEditingController(),
      destination = TextEditingController();
  List<Json>? trips;
  String? id;
  DateTime traveledOn = DateUtils.dateOnly(DateTime.now());
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    title.dispose();
    content.dispose();
    destination.dispose();
    super.dispose();
  }

  Future<void> load() => run(() async {
    final result = records(await widget.api.request('GET', '/itineraries'));
    trips = result
        .where(
          (trip) =>
              (trip['userId'] ?? trip['owner']?['id']).toString() ==
              widget.api.user?['id'].toString(),
        )
        .toList();
    if (!trips!.any((trip) => trip['id'].toString() == id)) id = null;
  });

  void publish() {
    if (!form.currentState!.validate()) return;
    run(() async {
      await widget.api.request(
        'POST',
        '/community',
        body: {
          'itineraryId': id,
          'title': title.text.trim(),
          'content': content.text.trim(),
          'destination': destination.text.trim(),
          'traveledOn': dayKey(traveledOn),
        },
      );
      if (mounted) Navigator.pop(context, true);
    });
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Chia sẻ chuyến đi')),
    body: Form(
      key: form,
      child: FeatureList(
        refresh: load,
        busy: busy,
        error: error,
        children: [
          if (trips?.isEmpty == true)
            const Text('Bạn cần tạo một kế hoạch của mình trước khi chia sẻ.'),
          if (trips?.isNotEmpty == true) ...[
            DropdownButtonFormField<String>(
              initialValue: id,
              isExpanded: true,
              decoration: const InputDecoration(labelText: 'Kế hoạch của bạn'),
              items: [
                for (final trip in trips!)
                  DropdownMenuItem(
                    value: trip['id'].toString(),
                    child: Text(
                      trip['name'].toString(),
                      overflow: TextOverflow.ellipsis,
                    ),
                  ),
              ],
              validator: (value) => value == null ? 'Hãy chọn kế hoạch.' : null,
              onChanged: busy
                  ? null
                  : (value) => setState(() {
                      id = value;
                      final trip = trips!.firstWhere(
                        (trip) => trip['id'].toString() == value,
                      );
                      title.text = trip['name'].toString();
                      destination.text = trip['destination']?.toString() ?? '';
                    }),
            ),
            const SizedBox(height: 12),
            featureField(title, 'Tiêu đề', required: true),
            featureField(destination, 'Điểm đến', required: true),
            featureField(content, 'Nội dung', lines: 4),
            OutlinedButton.icon(
              onPressed: busy
                  ? null
                  : () async {
                      final date = await showDatePicker(
                        context: context,
                        firstDate: DateTime(1900),
                        lastDate: DateTime.now(),
                        initialDate: traveledOn,
                      );
                      if (mounted && date != null) {
                        setState(() => traveledOn = date);
                      }
                    },
              icon: const Icon(Icons.event_outlined),
              label: Text('Ngày trải nghiệm · ${displayDate(traveledOn)}'),
            ),
            const Text('Bài viết và bản sao lịch trình sẽ hiển thị công khai.'),
            FilledButton(
              onPressed: busy ? null : publish,
              child: const Text('Đăng bài'),
            ),
          ],
        ],
      ),
    ),
  );
}

class CommunityPost extends StatefulWidget {
  final ApiClient api;
  final Future<void> Function() onTripChanged;
  final String id;
  const CommunityPost(this.api, this.onTripChanged, this.id, {super.key});
  @override
  State<CommunityPost> createState() => _CommunityPostState();
}

class _CommunityPostState extends State<CommunityPost> with FeatureRequest {
  final comment = TextEditingController();
  Json? post;
  bool copied = false;
  String get path => '/community/${widget.id}';
  @override
  void initState() {
    super.initState();
    load();
  }

  @override
  void dispose() {
    comment.dispose();
    super.dispose();
  }

  Future<void> fetch({bool more = false}) async {
    final query = more ? "?beforeComment=${post!['nextCommentCursor']}" : '';
    final next = await widget.api.request('GET', '$path$query') as Json;
    post = more
        ? {
            ...next,
            'comments': [
              ...records(post!['comments']),
              ...records(next['comments']),
            ],
          }
        : next;
  }

  Future<void> load() => run(fetch);

  @override
  Widget build(BuildContext context) {
    final data = post;
    final own =
        data?['author']?['id'].toString() == widget.api.user?['id'].toString();
    return Scaffold(
      appBar: AppBar(
        leadingWidth: 68,
        leading: const TravelBackButton(),
        titleSpacing: 10,
        title: const Text('Lịch trình cộng đồng'),
      ),
      body: FeatureList(
        refresh: load,
        padding: pageInset.copyWith(
          bottom: 24 + MediaQuery.viewPaddingOf(context).bottom,
        ),
        busy: busy,
        error: error,
        children: [
          if (data != null) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: Stack(
                children: [
                  Positioned.fill(
                    child: TravelPhoto(
                      url: imageAddress(widget.api, data['coverImage']),
                      asset: _communityCover(data),
                      height: 165,
                    ),
                  ),
                  Container(
                    constraints: const BoxConstraints(minHeight: 165),
                    width: double.infinity,
                    alignment: Alignment.bottomLeft,
                    padding: const EdgeInsets.all(14),
                    decoration: const BoxDecoration(
                      gradient: LinearGradient(
                        begin: Alignment.topCenter,
                        end: Alignment.bottomCenter,
                        colors: [Color(0x00123834), Color(0xf5123834)],
                      ),
                    ),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const TravelLabel(
                          'Lịch trình công khai',
                          color: Color(0xfff9e4da),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          data['title'].toString(),
                          style: Theme.of(context).textTheme.headlineSmall
                              ?.copyWith(color: Colors.white),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
            _CommunityBadges(data, detail: true),
            const SizedBox(height: 10),
            if (data['plan'] != null ||
                records(data['itinerary']).isNotEmpty) ...[
              Text(
                'Chi tiết từng ngày',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 10),
              for (var day = 1; day <= _communityDays(data); day++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: _PublicDay(data, day),
                ),
            ],
            if ((data['content'] ?? '').toString().trim().isNotEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Text(data['content'].toString()),
              ),
            if (data['author']?['name'] case final String name)
              Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Text(name),
              ),
            if (data['plan'] != null || records(data['itinerary']).isNotEmpty)
              OutlinedButton(
                onPressed: busy || copied
                    ? null
                    : () => run(() async {
                        await widget.api.request('POST', '$path/copy');
                        copied = true;
                        await widget.onTripChanged();
                        feedback('Đã lưu bản sao vào Chuyến đi của bạn.');
                      }),
                child: Text(copied ? 'Đã lưu lịch trình' : 'Lưu lịch trình'),
              ),
            if (!own)
              DropdownButtonFormField<int>(
                key: ValueKey(data['myRating']),
                initialValue: data['myRating'] as int?,
                decoration: const InputDecoration(
                  labelText: 'Đánh giá bài viết',
                ),
                items: [
                  for (var rating = 1; rating <= 5; rating++)
                    DropdownMenuItem(value: rating, child: Text('$rating sao')),
                ],
                onChanged: busy
                    ? null
                    : (rating) => run(() async {
                        await widget.api.request(
                          'PUT',
                          '$path/rating',
                          body: {'rating': rating},
                        );
                        await fetch();
                      }),
              ),
            if (data['myRating'] != null)
              TextButton(
                onPressed: busy
                    ? null
                    : () => run(() async {
                        await widget.api.request('DELETE', '$path/rating');
                        await fetch();
                      }),
                child: const Text('Xóa đánh giá của tôi'),
              ),
            const SizedBox(height: 16),
            Text('Bình luận', style: Theme.of(context).textTheme.titleLarge),
            for (final entry in records(data['comments'])) ...[
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(entry['author']['name'].toString()),
                subtitle: Text(entry['content'].toString()),
              ),
              for (final reply in records(entry['replies']))
                ListTile(
                  contentPadding: const EdgeInsets.only(left: 24),
                  title: Text(reply['author']['name'].toString()),
                  subtitle: Text(reply['content'].toString()),
                ),
            ],
            if (data['nextCommentCursor'] != null)
              TextButton(
                onPressed: busy ? null : () => run(() => fetch(more: true)),
                child: const Text('Xem bình luận cũ hơn'),
              ),
            TextField(
              controller: comment,
              enabled: !busy,
              maxLength: 1000,
              decoration: const InputDecoration(labelText: 'Viết bình luận'),
            ),
            FilledButton(
              onPressed: busy
                  ? null
                  : () {
                      final content = comment.text.trim();
                      if (content.isEmpty) return;
                      run(() async {
                        await widget.api.request(
                          'POST',
                          '$path/comments',
                          body: {'content': content},
                        );
                        if (mounted) comment.clear();
                        await fetch();
                      });
                    },
              child: const Text('Gửi bình luận'),
            ),
          ],
        ],
      ),
    );
  }
}

String? _communityCover(Json post) {
  final destination = post['destination']?.toString();
  return normalizeDestination(destination ?? '').contains('da nang')
      ? 'assets/son-tra.jpg'
      : destinationCover(destination);
}

Json _communityPlan(Json post) =>
    post['plan'] is Json ? post['plan'] as Json : {};
int _communityDays(Json post) =>
    tripDays(_communityPlan(post), records(post['itinerary']));

class _CommunityBadges extends StatelessWidget {
  final Json post;
  final bool detail;
  const _CommunityBadges(this.post, {this.detail = false});

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 7,
    runSpacing: 6,
    children: [
      if (post['plan'] != null || records(post['itinerary']).isNotEmpty)
        TravelBadge('${_communityDays(post)} ngày'),
      if (post['averageRating'] case final num rating)
        TravelBadge(
          "★  ${rating.toStringAsFixed(1).replaceFirst('.', ',')}${detail ? " · ${post['ratingCount']} đánh giá" : ""}",
          warm: true,
        ),
    ],
  );
}

class _ItinerarySuggestion extends StatelessWidget {
  final Json post;
  const _ItinerarySuggestion(this.post);

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final plan = _communityPlan(post);
    final stops = records(post['itinerary']);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: theme.colorScheme.primaryContainer,
        borderRadius: BorderRadius.circular(16),
      ),
      child: Padding(
        padding: const EdgeInsets.all(13),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const TravelLabel('Gợi ý từ lịch trình'),
            const SizedBox(height: 4),
            for (final day in stops.map(stopDay).toSet().take(3))
              Padding(
                padding: const EdgeInsets.only(top: 4),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      tripDayDate(plan, day) == null
                          ? 'Ngày $day'
                          : shortDate(tripDayDate(plan, day)!),
                      style: theme.textTheme.bodySmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        stops
                            .where((stop) => stopDay(stop) == day)
                            .take(2)
                            .map(stopName)
                            .join(' và '),
                        style: theme.textTheme.bodySmall,
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _PublicDay extends StatelessWidget {
  final Json post;
  final int day;
  const _PublicDay(this.post, this.day);

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final stops = records(post['itinerary'])
        .where((stop) => stopDay(stop) == day)
        .toList();
    final date = tripDayDate(_communityPlan(post), day);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TravelLabel("Ngày ${day.toString().padLeft(2, '0')}"),
            if (date != null)
              Text(shortDate(date), style: theme.textTheme.titleSmall),
            const SizedBox(height: 3),
            if (stops.isEmpty) const Text('Chưa có điểm dừng.'),
            if (stops.isNotEmpty)
              Text(
                stops.map(stopName).join('  →  '),
                style: theme.textTheme.titleSmall,
              ),
            for (final stop in stops)
              if (stop['note'] case final String note
                  when note.trim().isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 3),
                  child: Text(
                    note,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ),
          ],
        ),
      ),
    );
  }
}
