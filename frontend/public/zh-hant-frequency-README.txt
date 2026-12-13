Shiberu Traditional Chinese (Taiwan) Word Frequency List 2026
=============================================================

https://shiberu.app/traditional-chinese-frequency-list

The 60,000 most frequent Taiwan Mandarin (Traditional Chinese) words, most frequent first,
counted by Shiberu with its own word segmenter.

Files
-----

  zh-hant-frequency-2026.tsv         UTF-8, tab-separated, one header row
  zh-hant-frequency-2026.tsv.gz      the same file, gzip-compressed
  zh-hant-frequency-2026-README.txt  this file
  LICENSE-CC-BY-SA-4.0.txt           Creative Commons Attribution-ShareAlike 4.0 legal code

Stable links to the newest version: https://shiberu.app/data/frequency/zh-hant-frequency-latest.tsv
and https://shiberu.app/data/frequency/zh-hant-frequency-latest.tsv.gz

Columns
-------

  rank         1 = most frequent
  lemma        the word as written
  per_million  blended occurrences per million word tokens

How it was made
---------------

Sources (share of the blend):

  - FineWeb-2 (cmn_Hani) and HPLT 2.0 (zho_Hant), Taiwan documents (web pages, 17.5%): ODC-By 1.0 (FineWeb-2); CC0 1.0 (HPLT packaging); Common Crawl terms of use. https://huggingface.co/datasets/HuggingFaceFW/fineweb-2
  - CC-100 zh-Hant (web pages, 17.5%): No claims on the preparation; Common Crawl terms of use. https://data.statmt.org/cc-100/
  - PTT Gossiping, Dcard, discussion pages (HPLT 3.0) and forum pages of the crawls (online comments, 30%): Apache-2.0 (PTT sets); MIT (Dcard set); CC0 1.0 (HPLT packaging); forum pages as the crawls. https://github.com/zake7749/Gossiping-Chinese-Corpus
  - OpenSubtitles v2024 (OPUS, zh_TW and Taiwan files of zh_CN) (film and TV subtitles, 20%): OPUS: credit opensubtitles.org and cite Lison & Tiedemann 2016. https://opus.nlpl.eu/OpenSubtitles/corpus/version/OpenSubtitles
  - Chinese Wikipedia (zh-tw) (encyclopedia, 15%): CC BY-SA 4.0. https://huggingface.co/datasets/zetavg/zh-tw-wikipedia

Every text was run through Shiberu's Chinese segmenter (jieba with the
CC-CEDICT word list, the same one the Shiberu Reader and browser
extension use), so each key is a word as the Reader cuts it:
我覺得這家便當很好吃 -> 我 / 覺得 / 這家 / 便當 / 很 / 好吃.
Words are kept as written, in Traditional characters.

Each corpus gives a per-million rate for every word. The blend is a
weighted median: a word's score is the highest rate that corpora holding
at least half of the weight reach, so the written side (web + Wikipedia)
or the informal side (forums + subtitles) can carry a word, but no single
corpus can lift its own oddities. A word must occur in at least two
corpora and at least 3 times. In the web corpora a line repeated across
pages is read once and a word's biggest website counts at most as much
as all its other websites together. per_million is the blended rate.

Taiwan Mandarin only: no .cn/.hk/.mo or Hong Kong sites, no text
converted from Simplified, no pages using mostly mainland words, no
written Cantonese. Kept: names, particles, measure words. Left out:
numbers, anything with a digit, punctuation or another script's letter,
loan and gambling spam, content farms, Wikipedia copies, dictionary
sites, Simplified spellings whose Traditional spelling ranks 5x higher,
and variants Taiwan does not write (着, 裏, 爲 beside 著, 裡, 為).

Only counts are published: no text from any source is in these files.

Licence
-------

CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/); the legal code is in LICENSE-CC-BY-SA-4.0.txt.
You may copy, share and adapt the list for any purpose, including
commercially, as long as you give credit and share what you adapt from
it (for example a list built from this one) under the same licence.
Please credit it as:

  Shiberu Traditional Chinese (Taiwan) Word Frequency List 2026 by Shiberu (https://shiberu.app/traditional-chinese-frequency-list), licensed under CC BY-SA 4.0.

Source credits (please keep them with redistributed copies):

  - Contains information from FineWeb-2 (Hugging Face), made available under the Open Data Commons Attribution License (ODC-By) v1.0, built from Common Crawl.
  - HPLT 2.0 cleaned web data (High Performance Language Technologies project), packaging released under CC0 1.0, built from the Internet Archive and Common Crawl.
  - CC-100 zh-Hant (Conneau et al. 2020, "Unsupervised Cross-lingual Representation Learning at Scale"; Wenzek et al. 2020, "CCNet"), built from Common Crawl, via the Hugging Face mirror zetavg/CC-100-zh-Hant-merged.
  - PTT Gossiping QA dataset 2.0 by zake7749 (https://github.com/zake7749/Gossiping-Chinese-Corpus), Apache License 2.0.
  - PTT-Corpus-100K by Riyuechang (Hugging Face: Riyuechang/PTT-Corpus-100K_Gossiping-1400-39400), Apache License 2.0.
  - dcard_conversations (Hugging Face: iddle/dcard_conversations), MIT License.
  - HPLT 3.0 cmn_Hant pages its web-register labels mark as discussion (High Performance Language Technologies project, packaging released under CC0 1.0), and forum pages of the web crawls above.
  - OpenSubtitles v2024 from OPUS (http://www.opensubtitles.org/; P. Lison and J. Tiedemann, 2016, "OpenSubtitles2016: Extracting Large Parallel Corpora from Movie and TV Subtitles", LREC 2016).
  - Chinese Wikipedia in the zh-tw variant (Hugging Face: zetavg/zh-tw-wikipedia, 2023), CC BY-SA 4.0.

The sources are credited as their licences and terms ask. The list holds
statistics about the texts (which words occur and how often), not the texts.

Questions and corrections: support@shiberu.app
