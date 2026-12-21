---
# 첫 화면. 포트폴리오 문서처럼 위에서 아래로 이어지는 순서를 flow 에 적습니다.
# 항목 종류:
#   - text: statement          ← content/pages/ 안의 글 (statement, research, cv)
#   - heading: { en: ... }     ← 큰 구분 제목
#   - work: 작품폴더이름         ← 작품 (presentation: 을 붙이면 그 발표의 사진만)
#   - series: 시리즈이름         ← 시리즈 설명글
#   - image: ./images/파일      ← 참고 이미지 (caption: { ko: ..., en: ... } 선택)
#   - diagram: research | loop  ← 코드로 그린 도표
title: { ko: 피드백, en: Feedback }

# 첫 화면 그래프의 각 단어를 누르면 내려갈 곳 (시리즈 이름이나 작품 폴더 이름)
graph:
  feedback: feedback-systems
  balance: true-balancer
  transformation: ecdysis-and-atonement
  eternity: labyrinth

themes:
  - id: balance
    name: { ko: 균형, en: BALANCE }
    summary: { ko: 질서와 혼돈, en: order and chaos }
  - id: transformation
    name: { ko: 변형, en: TRANSFORMATION }
    summary: { ko: 고정과 순환, en: fixity and circulation }
  - id: eternity
    name: { ko: 영원, en: ETERNITY }
    summary: { ko: 생성과 소멸, en: creation and decay }

flow:
  - text: statement
  - text: research
  - diagram: research

  - heading: { ko: 현재 작업, en: Current Practice }
  - work: 2026-eating-eating-and-eating
  - work: 2026-organs-breathes-salt
  - work: 2026-labyrinth-2
  - series: labyrinth
  - image: ./images/cloverleaf.jpg
    caption: { ko: "참고 이미지: 미국 우드브리지의 클로버형 인터체인지", en: "Reference image: Cloverleaf in Woodbridge, US" }

  - heading: { ko: 주요 작업 2020–2025, en: Selected Works 2020–2025 }
  - work: 2021-live-feedback
  - series: feedback-systems
  - diagram: loop
  - work: 2022-the-true-balancer
    presentation: t4-install
  - work: 2023-logistic-feedback
  - work: 2025-youngso-nic-2
  - series: true-balancer
  - work: 2022-the-true-balancer
    presentation: t4-performance
  - work: 2021-constellation
  - series: ecdysis-and-atonement
  - image: ./images/agnus-dei.jpg
    caption: { ko: "참고 이미지: 프란시스코 데 수르바란, 〈하느님의 어린 양〉, 1640", en: "Reference image: Francisco de Zurbarán, Agnus Dei, 1640" }
  - work: 2024-salvation

  - text: cv
---
