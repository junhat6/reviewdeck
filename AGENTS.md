# AGENTS.md

この repo（非公開）は [OMrice8383/reviewdeck](https://github.com/OMrice8383/reviewdeck) から始めた本体。本家へ出す直しは公開 fork（junhat6/reviewdeck-contrib）から PR にする。

## 本家の取り込み

```sh
git remote add upstream https://github.com/OMrice8383/reviewdeck.git   # 初回だけ
scripts/upstream-check.sh            # 取り込むコミットがあれば 0、無ければ 1、失敗は 2（出力は 1 行）
git fetch upstream && git merge upstream/main   # ブランチで merge → npx vitest run → PR
```

## 直しの分け方

- 誰にでも役立つ直し（不具合・操作性）は 1 件 1 コミットにし、本家の最新 main から切ったブランチで本家へ PR を出す。
- 特定の環境・プロジェクト向けの設定や文言はこの repo だけに置き、本家向けのコミットに混ぜない。
