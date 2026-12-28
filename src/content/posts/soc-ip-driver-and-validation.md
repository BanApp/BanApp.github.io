---
title: "SoC IP 드라이버와 기능 검증"
description: "MMIO, DMA 및 완료 이벤트를 연결한 테스트 흐름과 출력 오류·타임아웃의 분석 방법을 정리한다."
date: "2026-12-29"
topic: "embedded"
tags: ["SoC","MMIO","DMA","Driver","Validation"]
lang: ko
draft: false
---

가상의 Processing IP를 제어하는 드라이버와 테스트 프로그램을 기준으로 입력 전달, 작업 완료, 출력 확인의 관계를 정리한다. 실제 제품의 소스 코드나 측정 결과가 아닌 공개 개념 기반의 예제다.

## 1. 일반 메모리와 MMIO 구분

MMIO(Memory-Mapped I/O)는 장치의 레지스터를 주소 공간에 매핑해 CPU에서 접근하는 방식이다.

```text
CPU Load/Store
     ↓
SoC Interconnect
     ├── Normal memory (RAM)
     └── Device registers (MMIO)
```

일반 메모리 읽기와 달리 장치 레지스터의 읽기·쓰기는 상태 변경이나 다른 부작용을 발생시킬 수 있다. 접근 크기, 주소 정렬, 읽기/쓰기 권한, 메모리 속성과 ordering을 장치 명세에 맞춰야 한다.

예를 들어 시작 명령을 MMIO로 기록한 뒤 실제 장치에서 그 쓰기를 언제 관찰하는지는 interconnect와 장치의 동작에도 영향을 받는다. Linux 드라이버에서는 적절한 MMIO mapping과 readl()/writel() 계열 API, DMA 매핑 및 순서 보장 규칙을 사용한다. 일반 포인터 접근이나 임의의 캐시 flush로 이를 대체하면 안 된다.

<iframe src="/interactive/architecture-lab.html?demo=mmio" title="MMIO 장치 접근 인터랙티브" width="100%" height="510" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=mmio)

OS 환경에서는 임의의 어셈블리 barrier를 추가하기 전에 OS의 atomic API, lock, DMA API를 사용하는 것이 중요하다. 실제 barrier 범위와 캐시 유지보수는 플랫폼 계약을 따르며, CPU의 Store가 완료되었다고 장치의 작업까지 완료된 것은 아니다.

## 2. SoC IP의 입력, 출력 및 완료 조건

가상의 SoC에 입력 배열을 읽어 각 원소에 1을 더한 뒤 출력 버퍼에 저장하는 Processing IP가 있다고 가정하자. IP의 내부 연산은 제품 사양에 따라 달라지지만, 검증의 기본 흐름은 공통적이다.

```text
                    Control Path
Host CPU / Driver ────── MMIO ──────▶ Processing IP
       │                                  │
       │         Data Path                │ DMA
       └────── Cache / Fabric / DDR ◀─────┘
                     │
             Input / Output Buffer

Processing IP ── IRQ / Completion ──▶ Host CPU
```

1. 입력 데이터를 준비하고 CPU와 장치가 사용하는 주소를 확인한다.
2. DMA 매핑, 버퍼 소유권 전달, 필요한 Cache 동기화를 수행한다.
3. 장치 명세에 따라 MMIO 레지스터를 설정하고 실행을 요청한다.
4. 제한 시간 안에 완료 상태나 인터럽트를 확인한다.
5. 출력 버퍼에 대한 CPU 접근을 동기화한 뒤 기대값과 비교한다.

### 간단한 Synthetic Workload

```c
// 특정 OS 또는 제품의 실제 드라이버 코드가 아닌 검증 흐름 의사 코드
const uint32_t input[] = {1, 2, 3, 4};
const uint32_t expected[] = {2, 3, 4, 5};

prepare_buffers(input, sizeof(input));
if (!map_and_sync_buffers_for_device()) {
    release_buffers_when_safe();
    return FAIL_MAPPING;
}

configure_ip_registers();
submit_workload();

if (!wait_for_completion(TIMEOUT)) {
    capture_diagnostics();
    quiesce_device_before_release();
    release_buffers_when_safe();
    return FAIL_TIMEOUT;
}

sync_output_for_cpu();
bool pass = compare_expected_output(expected, sizeof(expected));
release_buffers_when_safe();
return pass ? PASS : FAIL_DATA;
```

이 코드는 흐름을 설명하기 위한 의사 코드이며, 실제 MMIO 접근 방식·DMA 방향과 동기화·오류 복구 방법은 OS API 및 IP 명세에 맞춰야 한다. Linux에서는 `readl()`/`writel()` 계열 MMIO API와 DMA API를 사용한다. `volatile`만으로 메모리 순서나 데이터 일관성을 보장할 수 없고, DMB·DSB·ISB가 모든 종류의 Cache 문제를 해결하지도 않는다.

### 이전 출력값이 반환되는 경우

처리 IP에서 기대값 `[2, 3, 4, 5]` 대신 이전 요청의 결과가 돌아왔다고 가정하자.

| 조사 단계 | 관찰할 증거 | 가능한 원인 |
|---|---|---|
| 입력 준비 | 입력 패턴, 길이, CPU/DMA 주소 | 버퍼 주소·크기 오류 |
| 작업 제출 | MMIO 값, descriptor, 시작 조건 | 설정 순서·잘못된 레지스터 접근 |
| 데이터 전달 | DMA status, mapping, fault 정보 | DMA/Coherency/주소 변환 문제 |
| IP 동작 | 진행 상태, 오류 상태, 예상 연산 결과 | IP 기능·상태 전이 문제 |
| 완료 처리 | IRQ 상태, completion과 출력 유효 시점 | 너무 이른 완료, 인터럽트 누락, 버퍼 재사용 |
| 결과 확인 | 출력 패턴, 실패 반복 조건 | CPU가 이전 Cache 데이터를 읽음, 연산 오류 |

예를 들어 DMA 비일관성 플랫폼에서 출력 버퍼의 소유권 전환이나 필요한 동기화가 빠졌다면 CPU가 이전 Cache Line을 읽을 수도 있다. 이때 연산 유닛 자체를 수정하는 것이 아니라, 먼저 데이터 이동과 동기화 가설을 검증해야 한다. 반대로 정상적인 주소·버퍼·순서에서도 문제가 재현된다면 IP 내부 동작까지 조사 범위를 좁힌다.

## 3. 기능 테스트와 Stress Test

단일 요청이 성공한다고 모든 조건이 검증된 것은 아니다. 테스트를 다음과 같이 확장한다.

| Test Case | 검증 목적 |
|---|---|
| 단일 요청 / 고정 패턴 | 기본 기능과 기대값 일치 |
| 최솟값·최댓값·정렬 및 주소 경계 | 경계 조건 처리 |
| 연속 요청 / 버퍼 재사용 | 완료 상태, 소유권, 이전 데이터 혼입 |
| CPU 및 여러 IP 동시 부하 | 메모리 순서, 경합, 장시간 안정성 |
| 장치가 응답하지 않는 상황 | Timeout, 오류 기록, 안전한 복구 |
| 지원되는 Clock/Power 상태 변경 | 정상 재개, 성능 및 안정성 |

각 테스트에는 입력·seed, 반복 횟수, 기대 결과, 제한 시간, 첫 실패 위치, 해당 설정을 기록한다. 반복 가능한 작은 테스트부터 시작해 실패 조건을 하나씩 추가하면 원인을 좁히기 쉽다.

## 4. 실행 성능과 관찰 지점

IP 검증에서는 다음과 같이 측정 구간을 나누면 유용하다.

```text
Submit → Input Ready → Compute Done → Output Visible
   └──────────── End-to-End Latency ─────────────┘
```

- **Latency:** 한 요청이 끝나는 데 걸리는 시간.
- **Throughput:** 단위 시간당 처리할 수 있는 요청 수 또는 데이터 크기.
- **PMU:** CPU의 cycle, retired instruction, cache miss, stall 등 구현별 이벤트를 측정할 수 있는 장치.

동일한 입력, 주파수, 메모리 위치, 부하, 측정 구간으로 비교한다. PMU 이벤트는 코어별 정의·지원 여부가 다르므로 해당 코어 문서를 확인해야 한다. Fabric이나 DMA 관련 counter가 있다면 CPU counter와 함께 관찰하여 병목 가설을 구분한다.


## 5. 원인 후보의 구분

| 관찰한 문제 | 조사할 부분 |
|---|---|
| LW가 7 대신 0을 읽음 | 초기 데이터, Base/Offset, 접근 권한, 메모리 읽기 |
| 주소는 맞는데 목적 레지스터가 틀림 | 명령어 해석, 레지스터 번호, Writeback |
| SW의 결과가 예상 주소에 없음 | 저장 주소, 접근 폭, 저장할 데이터, 관찰 시점 |
| 특정 연산에서만 결과 오류 | 입력 피연산자, 연산 종류, 기대값의 폭 및 overflow 처리 |
| 주파수를 높일 때만 오류 | 동작 조건, 전력·클록, 타이밍 및 재현성 |

이 표는 원인 후보를 정리한 것이지, 결과만으로 특정 회로의 결함을 단정하는 방법은 아니다.

CPU, DMA, IP는 서로 다른 명세를 따르므로 주소·소유권·완료·연산 결과를 나누어서 관찰한다. 가상의 출력 비교나 스트레스 테스트가 실제 제품에 대한 검증 완료를 의미하지는 않는다.

## 함께 읽기

- [컴퓨터 실행 모델: 폰 노이만, 스택 머신, 데이터 플로우](/notes/execution-models-von-neumann-stack-dataflow/)
- [멀티코어 공유 메모리와 캐시 일관성](/notes/03-multicore-shared-memory-cache-coherency/)
- [CPU 명령어 실행 결과와 하드웨어 디버깅](/notes/instruction-state-debugging/)

## 참고 자료

- [Linux Kernel — Bus-Independent Device Accesses](https://docs.kernel.org/driver-api/device-io.html)
- [Linux Kernel — Dynamic DMA mapping Guide](https://docs.kernel.org/core-api/dma-api-howto.html)
- [Linux Kernel — DMA API](https://docs.kernel.org/core-api/dma-api.html)
