# Moodle Document Downloader for Microsoft Edge

**English** · [Tiếng Việt](README.vi.md)

![Course documents moving into a download folder](docs/assets/moodle-downloader-cover.webp)

Save multiple files from a Moodle course in one batch. Keep the course's chapter folders, or put all selected files in a single folder you can copy in one step.

**[Download the Edge extension (.zip)](https://github.com/QuangVuDuc006/Moodle_dowloader/raw/refs/heads/main/dist/moodle-edge-downloader.zip)** · [Installation](#installation) · [How to use it](#how-to-use-it)

## Installation

You'll need Microsoft Edge on a desktop computer and access to the Moodle course. The extension's own buttons are currently in Vietnamese. The key labels are translated below.

1. Download and extract [moodle-edge-downloader.zip](https://github.com/QuangVuDuc006/Moodle_dowloader/raw/refs/heads/main/dist/moodle-edge-downloader.zip). On Windows, right-click the ZIP and choose **Extract All**.
2. In Edge, open `edge://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and choose the extracted folder that contains `manifest.json`. Keep that folder in place after installation.
4. Open Edge's **Extensions** menu and select **Moodle Document Downloader**. You can pin it to the toolbar for quick access.

## How to use it

1. Sign in to Moodle and open the **main page of a course**.
2. Open the extension and click **Quét tài liệu** (Scan files).
3. Tick individual files or click **Chọn tất cả** (Select all). The list stays grouped by week or chapter so you can see where each file came from.
4. Under **Cách lưu tệp** (Folder layout), pick an option below. Click **Tải mục đã chọn** (Download selected files) and wait for the batch to finish before starting another.

| Folder layout | Example inside your Edge downloads folder |
| --- | --- |
| **Chia theo chương** (By chapter, default) | `Data Structures/C3 - Lists/Lecture.pdf` |
| **Gom chung một thư mục** (Single folder) | `Data Structures - Tất cả tài liệu/Lecture.pdf` |

If filenames match, both files are kept with names such as `Lecture.pdf` and `Lecture (2).pdf`. You can close and reopen the popup to check progress. To retry failed files, select them and click **Thử lại mục lỗi đã chọn** (Retry selected failed files). Retried files use the original folder layout.

## What it can download

- Files posted on a course page or in Moodle folders, including PDF, Word, PowerPoint, Excel and ZIP files.
- Attachments in Moodle Pages, Books and assignment instructions. **Quét cả Page, Book & đề bài** (Scan pages, books and assignment instructions) is on by default.
- External links, locked items and some Moodle folders appear separately for manual access. Grades, submissions, quizzes and forum content are outside the download scope.

The extension uses your current Moodle session and the access your account already has. It stores scan results and download progress locally in Edge. It uses the `activeTab`, `scripting`, `downloads` and `storage` permissions and sends no data to third-party servers.

> [!NOTE]
> Tested in Microsoft Edge with a simulated Moodle course. Scan results can vary with each school's Moodle version, theme and settings.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| Edge can't load the extension | Extract the ZIP first and select the folder containing `manifest.json`. |
| The extension doesn't recognize the course | Open the main course page, often at `/course/view.php?id=...`, then scan again. |
| Your Moodle session expired | Sign in again and retry the failed files. If that doesn't work, scan again for fresh links. |
| The scan is incomplete or a file is missing | Check the popup warning, compare the list with the course page and open missing items directly in Moodle. |
| A link must be opened manually | Open it in Moodle or the linked service, then use that page's download option if available. |

## Updating

Download the latest ZIP and extract its contents into the same folder you selected at installation. Open `edge://extensions` and click **Reload** on the extension's card.

## Development and feedback

Run `npm test` with Node.js 24 or later. To try the local demo, run `node demo/mock-moodle-server.mjs 4173` and open `http://127.0.0.1:4173/course/view.php?id=101` in Edge. Use `npm run package` with Python 3 to rebuild the ZIP.

[Report an issue](https://github.com/QuangVuDuc006/Moodle_dowloader/issues/new) with your Edge version, the type of Moodle resource and the steps to reproduce it. Remove account details and private course links before sharing screenshots.
