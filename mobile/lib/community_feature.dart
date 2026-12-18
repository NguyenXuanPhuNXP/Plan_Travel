import 'package:flutter/material.dart';

import 'api_client.dart';
import 'feature_widgets.dart';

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
    busy: busy,
    error: error,
    children: [
      Text(
        'Bản tin chuyến đi',
        style: Theme.of(context).textTheme.headlineSmall,
      ),
      const SizedBox(height: 12),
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
      for (final post in posts ?? <Json>[])
        Padding(
          padding: const EdgeInsets.only(top: 16),
          child: Card(
            clipBehavior: Clip.antiAlias,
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
                  featurePhoto(imageAddress(widget.api, post['coverImage'])),
                  ListTile(
                    title: Text(post['title'].toString()),
                    subtitle: Text(
                      "${post['destination']} · ${post['author']?['name'] ?? ''}",
                    ),
                    trailing: const Icon(Icons.chevron_right),
                  ),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
                    child: Text(
                      "${post['commentCount']} bình luận · ${post['ratingCount']} đánh giá",
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      if (cursor != null)
        TextButton(
          onPressed: busy ? null : () => run(() => fetch(more: true)),
          child: const Text('Xem thêm bài viết'),
        ),
    ],
  );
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
      appBar: AppBar(title: const Text('Bài viết chuyến đi')),
      body: FeatureList(
        refresh: load,
        busy: busy,
        error: error,
        children: [
          if (data != null) ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(16),
              child: featurePhoto(imageAddress(widget.api, data['coverImage'])),
            ),
            Text(
              data['title'].toString(),
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            Text("${data['author']?['name'] ?? ''} · ${data['destination']}"),
            if ((data['content'] ?? '').toString().isNotEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: Text(data['content'].toString()),
              ),
            for (final item in records(data['itinerary']))
              ListTile(
                leading: const Icon(Icons.place_outlined),
                contentPadding: EdgeInsets.zero,
                title: Text(item['name'].toString()),
                subtitle: Text("Ngày ${item['day'] ?? 1}"),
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
