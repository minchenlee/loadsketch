# loadsketch

[English](README.md) · **[브라우저에서 바로 써 보기](https://loadsketch.mclee.dev)**

> 이 문서에서는 loadsketch를 한국어로 간단히 소개합니다. 자세한 내용과 최신 정보는 [영어 README](README.md)를 봐 주세요. (영어 README 기준: 2026-11-29)
>
> 한국어가 모국어가 아니라 이 문서는 AI로 번역한 뒤 다른 AI 도구에 검토를 맡겼습니다. 어색한 표현이 있으면 이슈로 알려 주세요.

loadsketch는 시스템 설계를 공부하기 위한 시뮬레이터입니다. 캔버스에 컴포넌트를 놓고 연결한 뒤 트래픽을 보내면, 어디서 요청이 쌓이는지, 지연 시간이 어떻게 늘어나는지, 어떤 컴포넌트가 먼저 한계에 이르는지 볼 수 있습니다.

![loadsketch의 재시도 폭주 예제에서 트래픽이 잦아든 뒤에도 재시도 때문에 API 서버의 과부하가 계속됩니다](docs/images/retry-storm-en.gif)

## 할 수 있는 것

- 각 요청이 경로에 있는 컴포넌트를 거치는 과정을 이산 사건 시뮬레이션으로 재현합니다. 큐, 타임아웃, 재시도, 서킷 브레이커, 장애를 모두 다룹니다.
- **Find limit**은 트래픽을 단계적으로 늘려 SLO(p99 1000 ms 이하, 오류율 1% 이하)를 벗어나는 시점과 가장 먼저 한계에 이르는 컴포넌트를 보여 줍니다.
- 실행이 끝나면 무슨 일이 왜 일어났는지 시간 순서대로 설명합니다.
- 로드 밸런서, API 서버, 캐시, DB, 큐, CDN 등 컴포넌트 16종이 있고, 모든 파라미터를 바꿀 수 있습니다.
- 재시도 폭주(retry storm), 캐시 스탬피드(cache stampede), 회색 장애(gray failure) 등을 다룬 예제 48개와 장애 대응 연습 8개가 있습니다. 주어진 요구 사항에 맞춰 설계하는 문제 6개와 예산 제한이 있는 문제 3개도 있습니다.
- [/learn/](https://loadsketch.mclee.dev/learn/)에 입문 강의 19개가 있습니다. 결과를 먼저 예측하고, 실행해 보고, 설계를 바꿔 보는 방식입니다.
- Terraform plan JSON을 불러와 설계로 변환할 수 있고, 같은 엔진을 CLI에서도 쓸 수 있습니다.

## 쓰는 방법

브라우저에서 [loadsketch.mclee.dev](https://loadsketch.mclee.dev)를 열면 됩니다. 가입은 필요 없습니다. 로컬에서 돌리려면 Node.js 22.18 이상이 필요합니다.

```sh
git clone https://github.com/minchenlee/loadsketch.git
cd loadsketch
npm install
npm run dev
```

## 알아 두실 점

- 화면과 강의는 **영어와 중국어 번체로만** 제공됩니다. 한국어 화면은 아직 없습니다.
- 학습용 모델입니다. 병목이 어디서 생기고 재시도가 부하를 어떻게 키우는지 파악하는 데는 쓸 수 있지만, 시뮬레이션에서 나온 수치로 실제 서비스 용량을 정하면 안 됩니다. 검증 내용은 [docs/accuracy.md](docs/accuracy.md)에 있습니다.
- 공유 링크의 설계 데이터는 URL의 `#` 뒤에 들어가므로 서버로 전송되지 않습니다. 사이트 자체는 AI 모델을 호출하지 않습니다.
- MIT 라이선스입니다. 시뮬레이션 결과가 실제와 다르면 [이슈](https://github.com/minchenlee/loadsketch/issues/new?template=sim-vs-real.yml)로 알려 주세요.
