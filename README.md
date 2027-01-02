# My Tube

A personal video site for studying. Plain HTML, CSS and JavaScript, no build step. Videos play only in the official YouTube player.

Working now: podcasts and videos. The other sections are empty placeholders. The video test is in `test.html`.

- **Podcasts** are read from each show's public feed and play from the show's own server. Shows can be added by name (Apple's podcast search) or by feed address.
- **Videos** come from Vimeo channels you follow (NYSE TV, Stifel, Trader TV, RBC, SIFMA, Hedgeweek, Bloomberg events and The Market to start with, and more suggested on the page) in Vimeo's official player, and from MIT OpenCourseWare finance lectures (CC BY-NC-SA, hosted by the Internet Archive). Follow more channels or add single videos by link.
- The channel lists use Vimeo's old public interface (`vimeo.com/api/v2`). It needs no key, but Vimeo no longer maintains it. If it stops, single videos can still be added by link.
- **Video test** tries YouTube's player without its script, CNBC, SRF, TED, Bloomberg and a small YouTube window, and writes a report to copy.
- Your shows, videos and listening positions are saved only in your browser. There is no export yet.

## Create your YouTube API key

Free, no payment card needed for this API. Use a private Google account.

1. Open https://console.cloud.google.com and create a new project, for example "My Tube".
2. Open **APIs & Services > Library**, search for **YouTube Data API v3** and click **Enable**.
3. Open **APIs & Services > Credentials**, then **Create credentials > API key**.
4. Under **Application restrictions**, choose **Websites** and add these two entries:
   - `tyrxno.github.io`
   - `tyrxno.github.io/*`
5. Under **API restrictions**, choose **Restrict key** and tick only **YouTube Data API v3**. Leave the service account option off.
6. Save and copy the key. New settings can take a few minutes to work.

Enter the key only on the site itself. Never put it in this repository, in a chat or in an email.

The website entry covers every site under `tyrxno.github.io`, because browsers send Google only the domain and not the folder.

## Free daily limits

- 10,000 units a day. Loading video details, channel details or a channel's uploads costs 1 unit per request.
- Searches have a separate limit of 100 a day.
- Limits reset at midnight Pacific Time, which is 09:00 in Switzerland for most of the year.

Source: https://developers.google.com/youtube/data/determine_quota_cost

## Plan

1. Skeleton and connection test (done)
2. Podcasts and videos (this version), more sources after the video test, subscriptions import, feed, watch page with notes
3. Personalised home, study mode, search, saved lists, history
4. Final hosting, backup and user guide

## YouTube rules that shape the design

- The small player must stay visible, be at least 200 by 200 pixels and have nothing on top of it. Playing in the background or while hidden is not allowed.
- Stored YouTube data must be refreshed or deleted after 30 days. Exports should hold your own notes and lists plus video IDs, not old YouTube data.
- YouTube's search results must not be altered or mixed with other sources. Search will show them as delivered.
- YouTube does not allow new metrics to be calculated from its data. Ranking should therefore rely on your own choices (topics, followed channels, saves, thumbs), and show no invented video or channel scores. Using recency and length for ranking is a grey area.
- The site must not copy YouTube's core experience without adding its own value. Notes, study mode and subject lists are that value.
- The site must link to YouTube's terms and have a privacy policy.

Sources: https://developers.google.com/youtube/terms/developer-policies and https://developers.google.com/youtube/terms/required-minimum-functionality
