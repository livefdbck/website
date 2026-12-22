---
# 첫 화면. 순서(flow)는 관리자 화면의 "첫 화면·글 → 첫 화면"에서 끌어서 바꿀 수 있어요.
title: { ko: 피드백, en: Feedback }

# 첫 화면 그래프의 각 단어를 누르면 내려갈 곳 (시리즈 이름이나 작품 폴더 이름)
graph:
  feedback: feedback-systems
  balance: true-balancer
  transformation: ecdysis-and-atonement
  eternity: labyrinth

themes:
  - id: feedback
    name: { ko: 피드백, en: FEEDBACK }
  - id: eternity
    name: { ko: 영원, en: ETERNITY }
    summary: { ko: 생성과 소멸, en: creation and decay }
  - id: transformation
    name: { ko: 변형, en: TRANSFORMATION }
    summary: { ko: 고정과 순환, en: fixity and circulation }
  - id: balance
    name: { ko: 균형, en: BALANCE }
    summary: { ko: 질서와 혼돈, en: order and chaos }

flow:
  - type: text
    text: statement
  - type: text
    text: research
  - type: diagram
    diagram: research

  - type: heading
    heading: { ko: 현재 작업, en: Current Practice }
  - type: work
    work: 2026-eating-eating-and-eating
  - type: work
    work: 2026-organs-breathes-salt
  - type: work
    work: 2026-labyrinth-2
  - type: series
    series: labyrinth
  - type: image
    image: ./images/cloverleaf.jpg
    caption: { ko: "참고 이미지: 미국 우드브리지의 클로버형 인터체인지", en: "Reference image: Cloverleaf in Woodbridge, US" }
    width: 50

  - type: heading
    heading: { ko: 주요 작업 2020–2025, en: Selected Works 2020–2025 }
  - type: work
    work: 2021-live-feedback
  - type: series
    series: feedback-systems
    sep: false
  - type: diagram
    diagram: loop
  - type: work
    work: 2022-the-true-balancer
    presentation: t4-install
  - type: work
    work: 2023-logistic-feedback
  - type: work
    work: 2025-youngso-nic-2
  - type: series
    series: true-balancer
  - type: work
    work: 2022-the-true-balancer
    presentation: t4-performance
  - type: work
    work: 2021-constellation
  - type: series
    series: ecdysis-and-atonement
  - type: image
    image: ./images/agnus-dei.jpg
    caption: { ko: "참고 이미지: 프란시스코 데 수르바란, 〈하느님의 어린 양〉, 1640", en: "Reference image: Francisco de Zurbarán, Agnus Dei, 1640" }
    width: 50
  - type: work
    work: 2024-salvation

  - type: text
    text: cv
graph_style:
  stroke: 2
  label_size: 23
research_diagram:
  font_size: 15
  stroke: 1
  fill_opacity: 10
  label_bg: "#000000"
  label_bg_opacity: 0
loop_diagram:
  font_size: 14
  input:
    radius: 0.97
    angle: 174
    color: "#ffffff"
    bg: "#000000"
  output:
    angle: 121
    radius: 0.95
    bg: "#000000"
  medium:
    radius: 0.2
    angle: 315
    bg: "#000000"
  upright: true
  tag_bg: "#000000"
  direction: -1
  wiggle: 7
---
