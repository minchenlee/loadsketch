# loadsketch

[English](README.md) · **[브라우저에서 바로 써 보기](https://loadsketch.mclee.dev)**

> 이 문서는 짧은 한국어 안내입니다. 자세한 내용과 최신 정보는 [영어 README](README.md)를 봐 주세요. (영어 README 기준: 2026-11-29)
>
> 저는 한국어 원어민이 아니어서 AI 번역을 쓰고 다듬었습니다. 어색한 표현이 있으면 이슈로 알려 주세요.

loadsketch는 시스템 설계를 공부하기 위한 시뮬레이터입니다. 캔버스에 컴포넌트를 놓고 연결한 뒤 트래픽을 보내면, 어디서 요청이 쌓이는지, 지연 시간이 어떻게 늘어나는지, 무엇이 먼저 무너지는지 볼 수 있습니다.

![loadsketch의 재시도 폭주: 트래픽 급증이 끝난 뒤에도 재시도 때문에 API 서버가 계속 과부하 상태로 남습니다](docs/images/retry-storm-en.gif)

## 할 수 있는 것

- 요청 하나하나가 모든 컴포넌트를 실제로 거쳐 가는 이산 사건 시뮬레이션입니다. 큐, 타임아웃, 재시도, 서킷 브레이커, 장애를 모두 다룹니다.
- **Find limit**: 트래픽을 단계적으로 올리면서 설계가 SLO(p99 1000 ms 이하, 오류율 1% 이하)를 언제 못 지키는지, 어떤 컴포넌트가 먼저 한계에 닿는지 보여 줍니다.
- 실행이 끝나면 무슨 일이 왜 일어났는지 시간 순서대로 설명합니다.
- 로드 밸런서, API 서버, 캐시, DB, 큐, CDN 등 16종 컴포넌트가 있고, 모든 파라미터를 바꿀 수 있습니다.
- 예제 48개(재시도 폭주, 캐시 스탬피드, 회색 장애 등), 장애 대응 연습 8개, 요구 사항에서 시작하는 설계 문제 6개, 예산 제약 문제 3개가 있습니다.
- [/learn/](https://loadsketch.mclee.dev/learn/)에 입문 강의 19개가 있습니다. 결과를 먼저 예측하고, 실행해 보고, 설계를 바꿔 보는 방식입니다.
- Terraform plan JSON을 설계로 가져올 수 있고, 같은 엔진을 CLI로도 쓸 수 있습니다.

## 쓰는 방법

브라우저에서 [loadsketch.mclee.dev](https://loadsketch.mclee.dev)를 열면 됩니다. 가입은 필요 없습니다. 로컬에서 돌리려면 Node.js 22.18 이상이 필요합니다.

```sh
git clone https://github.com/minchenlee/loadsketch.git
cd loadsketch
npm install
npm run dev
```

## 알아 두실 점

- 화면과 강의는 **영어와 번체 중국어만** 지원합니다. 한국어 화면은 아직 없습니다.
- 학습용 모델입니다. 병목이 어디서 생기는지, 재시도가 부하를 어떻게 키우는지 같은 방향과 원리는 믿을 만하지만, 실제 서비스의 용량을 이 숫자로 정하면 안 됩니다. 검증 내용은 [docs/accuracy.md](docs/accuracy.md)에 있습니다.
- 공유 링크는 설계를 URL의 `#` 뒤에 담기 때문에 서버로 전송되지 않습니다. 사이트 자체는 AI 모델을 호출하지 않습니다.
- MIT 라이선스입니다. 시뮬레이션 결과가 실제와 다르면 [이슈](https://github.com/minchenlee/loadsketch/issues/new?template=sim-vs-real.yml)로 알려 주세요.
