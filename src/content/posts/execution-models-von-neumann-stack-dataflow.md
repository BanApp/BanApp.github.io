---
title: "명령어와 데이터는 SoC에서 어떻게 실행될까? — 실행 모델과 Silicon Validation"
description: "폰 노이만, 스택 머신, 데이터 플로우를 비교하고 CPU 실행, MMIO·DMA·Fabric, Synthetic Workload와 Silicon Validation에 연결한다."
date: "2026-12-26"
topic: "architecture"
tags: ["Architecture", "Von Neumann", "Stack Machine", "Dataflow", "Silicon Validation", "SoC", "Device Driver"]
lang: ko
draft: false
---

> **요약:** CPU의 명령어 실행, 데이터 의존성, 메모리 병목을 이해하고, 이를 SoC의 IP 드라이버·Synthetic Workload·하드웨어 검증에 연결한다.
>
> 본 글의 아키텍처, 레지스터, 코드, 측정값은 공개 자료에 기반한 학습용 가상 예제다. 특정 회사의 실제 제품, 내부 설계, 테스트 코드 또는 측정 결과를 나타내지 않는다.

## 1. 같은 계산, 서로 다른 실행 방식

다음 계산을 수행한다고 가정하자.

```c
result = (3 + 5) * (7 - 2); // 40
```

CPU는 이를 덧셈, 뺄셈, 곱셈으로 나누어 처리한다. 어떤 순서로 명령어를 실행하는지, 데이터가 어디에 저장되는지, 결과가 언제 다음 연산에 전달되는지가 중요하다.

세 개념은 서로 다른 분류 기준을 설명한다.

| 개념 | 핵심 질문 | 검증과의 관계 |
|---|---|---|
| 폰 노이만 구조 | 명령어와 데이터는 어디에서 공급되는가? | CPU 실행 흐름, 메모리 병목 |
| 스택 머신 | 피연산자와 중간 결과를 어떻게 표현하는가? | 실행 모델 비교를 위한 기초 |
| 데이터 플로우 | 어떤 데이터가 준비되면 연산을 시작할 수 있는가? | 데이터 의존성, 병렬 실행, IP 간 동기화 |

이 셋은 상호 배타적인 컴퓨터 분류가 아니다. 예를 들어 폰 노이만 컴퓨터에서 스택 기반 가상 머신을 실행할 수 있고, 현대 CPU도 내부적으로 데이터 의존성을 고려해 명령어를 스케줄링한다.

## 2. 폰 노이만 구조: CPU가 명령어를 실행하는 과정

폰 노이만 구조에서는 프로그램의 명령어도 메모리에 저장된다. 전통적인 제어 흐름 모델에서 PC(Program Counter)는 다음 명령어의 주소를 나타낸다.

```text
Memory / Cache
     │ 명령어 및 데이터 공급
     ▼
Fetch → Decode → Execute → Writeback
                          │
                     Register File
```

AArch64의 가상 실행 예제에서 X0~X3에 3, 5, 7, 2가 들어 있다면 다음처럼 표현할 수 있다.

```asm
ADD X4, X0, X1    // X4 = 8
SUB X5, X2, X3    // X5 = 5
MUL X6, X4, X5    // X6 = 40
```

아래 시뮬레이션은 같은 계산을 가상의 R 레지스터 모델로 표현한다. 레지스터 이름은 다르지만 데이터 의존성은 같다.

이제 검증 엔지니어는 두 종류의 질문을 구분할 수 있다.

- **기능 검증:** X6의 값이 예상한 40인가? 명령어가 ISA에서 정의한 결과를 만들었는가?
- **성능 검증:** 연산은 몇 사이클이 걸렸으며, 예상보다 느리다면 명령어 의존성·메모리 지연·실행 자원 중 어디가 원인인가?

ISA는 명령어의 관찰 가능한 동작을 정의한다. 실제 Fetch, Decode, Pipeline, Cache 및 Out-of-Order Execution의 구현은 코어마다 다르다. 명령어가 프로그램에 기록된 순서와 내부 처리 순서가 반드시 같지는 않다. 하드웨어는 해당 ISA가 허용하는 관찰 결과를 만들어야 한다.

<iframe src="/interactive/architecture-lab.html?demo=vonneumann" title="폰 노이만 실행 과정" width="100%" height="525" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=vonneumann)

### Von Neumann Bottleneck

연산 유닛이 아무리 빠르더라도 Cache나 DRAM에서 데이터가 늦게 전달되면 CPU는 작업을 기다려야 한다.

```text
CPU / GPU / DMA 등의 요청
          ↓
      SoC Fabric (NoC)
          ↓
 Memory Controller / DRAM
```

여러 IP가 동시에 메모리를 요청하면 Fabric과 메모리 컨트롤러의 경합으로 지연이 증가할 수 있다. 따라서 가속기 연산 속도뿐 아니라 CPU, 인터커넥트, 메모리 시스템을 함께 살펴보는 것이 SoC 검증에서 중요하다. 현대 CPU가 명령어용 L1 Cache와 데이터용 L1 Cache를 분리하더라도 상위 레벨의 자원은 공유할 수 있다.

## 3. 스택 머신: 피연산자를 전달하는 방법

레지스터 기반 ISA는 명령어에서 피연산자를 직접 지정한다. 스택 머신은 Operand Stack의 값을 사용하는 모델이다.

```text
PUSH 3 → PUSH 5 → ADD → PUSH 7 → PUSH 2 → SUB → MUL
```

| 주요 단계 | 스택 (아래 → 위) |
|---|---|
| PUSH 3, PUSH 5 | [3, 5] |
| ADD | [8] |
| PUSH 7, PUSH 2 | [8, 7, 2] |
| SUB | [8, 5] |
| MUL | [40] |

위 명령어는 교육용 의사 명령어다. 스택 머신의 Operand Stack은 C/C++ 함수 호출에 사용되는 Call Stack과 다른 개념이다. JVM 등에서 스택 기반 명령어를 사용하지만, 실제 CPU에서 이를 실행할 때 중간 값은 물리 레지스터로 최적화될 수 있다. 스택 연산 횟수를 실제 메모리 접근 횟수로 간주할 수 없다.

<iframe src="/interactive/architecture-lab.html?demo=stack" title="Operand stack 단계별 시뮬레이션" width="100%" height="625" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=stack)

이 글의 목표는 다양한 실행 모델의 차이를 이해하는 것이다. SoC 드라이버와 실리콘 검증을 준비한다면 스택 머신 자체를 깊게 분석하기보다 CPU 레지스터, 데이터 의존성, 메모리 접근을 우선 학습하는 편이 직접적으로 유용하다.

## 4. 데이터 플로우: 데이터가 준비되어야 연산할 수 있다

```text
3 ─┐             7 ─┐
   ADD              SUB
5 ─┘ │           2 ─┘ │
     8                5
     └────── MUL ─────┘
              │
             40
```

ADD와 SUB는 서로 독립적이다. 실행 자원이 충분하다면 동시에 처리할 수 있다. 그러나 MUL은 두 결과가 준비될 때까지 기다려야 한다.

| 가상의 타임 슬롯 | 순차 실행 | 독립 연산 병렬 실행 |
|---|---|---|
| 1 | ADD | ADD + SUB |
| 2 | SUB | MUL |
| 3 | MUL | 완료 |

각 연산이 한 슬롯을 차지한다는 단순 모델이며 실제 CPU의 클록 수가 아니다. 현대 Out-of-Order CPU도 독립 명령어를 병렬로 처리할 수 있으므로 이 예제만으로 특정 실행 모델의 우위를 단정할 수 없다.

데이터 플로우 관점의 핵심은 **어떤 작업이 어떤 결과에 의존하는지 파악하는 것**이다. 실제 실행에는 입력 준비 외에도 실행 유닛, 버퍼 공간, 제어 흐름, 자원 경합 등의 조건이 영향을 준다.

<iframe src="/interactive/architecture-lab.html?demo=dataflow" title="Dataflow graph 단계별 시뮬레이션" width="100%" height="580" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=dataflow)

### SoC에서도 데이터 의존성이 존재한다

CPU 명령어 사이뿐 아니라 SoC의 IP 사이에도 데이터 의존성이 있다. 예를 들어 Camera Interface가 프레임을 저장하고, 다른 IP가 그 프레임을 처리한다면 다음 조건이 성립해야 한다.

```text
Camera Interface → DMA → Input Buffer
                             ↓ 입력 준비 완료
                         Processing IP
                             ↓ 연산 및 출력 완료
                         Output Buffer → Host CPU
```

처리 IP가 입력을 읽기 전에 Camera/DMA의 작업이 끝나야 한다. 또한 Host CPU가 결과를 읽기 전에 IP가 출력 버퍼 갱신을 완료해야 한다. 이러한 흐름은 NPU뿐 아니라 GPU, 영상 처리 IP, 네트워크 컨트롤러, 복사 엔진 등에도 적용할 수 있다. 순수 데이터 플로우 아키텍처와 동일하다는 뜻은 아니다.

## 5. Silicon Validation: 소프트웨어로 하드웨어의 동작을 검증한다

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

### 결과가 간헐적으로 틀리면 어디를 의심할까?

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

이처럼 CPU의 ISA, 드라이버 코드, IP 명세 및 메모리 시스템의 동작을 분리해서 분석하는 것이 중요하다.

## 6. 기능 검증에서 Stress Test까지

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

## 7. 성능 검증: 명령어 수와 클록 수는 다르다

Instruction Count는 완료된 명령어 수를, Cycle Count는 측정 구간에서 소비한 클록 사이클 수를 의미한다.

| 가상의 측정값 | 코드 A | 코드 B |
|---|---:|---:|
| Instructions | 100 | 60 |
| Cycles | 200 | 300 |
| CPI | 2 | 5 |

동일 클록에서 B는 더 적은 명령어를 수행하지만 실행에 더 많은 사이클을 소비한다. Cache Miss, Pipeline Stall, Fabric/DRAM 경합 등 원인은 다양하다. 해당 예시는 실측값이 아니다.

IP 검증에서는 다음과 같이 측정 구간을 나누면 유용하다.

```text
Submit → Input Ready → Compute Done → Output Visible
   └──────────── End-to-End Latency ─────────────┘
```

- **Latency:** 한 요청이 끝나는 데 걸리는 시간.
- **Throughput:** 단위 시간당 처리할 수 있는 요청 수 또는 데이터 크기.
- **PMU:** CPU의 cycle, retired instruction, cache miss, stall 등 구현별 이벤트를 측정할 수 있는 장치.

동일한 입력, 주파수, 메모리 위치, 부하, 측정 구간으로 비교한다. PMU 이벤트는 코어별 정의·지원 여부가 다르므로 해당 코어 문서를 확인해야 한다. Fabric이나 DMA 관련 counter가 있다면 CPU counter와 함께 관찰하여 병목 가설을 구분한다.

## 8. 디버깅 관점: RTL Emulation에서 실제 Silicon까지

| 환경 | 주된 관찰 대상 |
|---|---|
| RTL simulation | 신호·프로토콜 수준 동작, 기능적 결함 |
| Hardware emulation | 실제에 가까운 테스트 SW와 드라이버의 HW/SW 동작 |
| Post-silicon | 실제 칩과 보드에서의 기능, 타이밍, 전력·성능, 시스템 상호작용 |

실제 실리콘에서 실패하면 JTAG 디버거의 PC, 레지스터 덤프, Exception 정보, 지원되는 Trace, IP status 및 fault 기록을 활용해 가설별 증거를 수집한다. 예를 들어 TRACE32의 `List.Mix`로 실행 명령어를 확인하고 `Register.view`로 현재 코어의 상태를 확인할 수 있다. 실제 Trace 설정 및 관찰 가능 범위는 플랫폼에 따라 다르며, Breakpoint나 Single Step은 타이밍과 경합 조건을 바꿀 수 있다는 점에 유의한다.

## 정리

- CPU 명령어 실행을 이해하면 드라이버의 실행 흐름과 예외 원인을 추적할 수 있다.
- 데이터 의존성은 명령어뿐 아니라 DMA, Fabric, 처리 IP, 완료 이벤트 사이에서도 관찰해야 한다.
- 올바른 출력뿐 아니라 입력 전달, 버퍼 소유권, 동기화, 완료 조건, 성능 및 복구를 검증해야 한다.
- AI 가속기는 이러한 원칙이 적용되는 여러 SoC IP 중 하나다. 담당하는 IP에 따라 내부 연산 모델에 관한 추가 학습이 필요하다.

핵심은 특정 가속기만 깊게 공부하는 것이 아니라 **CPU에서 실행되는 테스트 소프트웨어가 SoC 전체를 어떻게 제어하고, 각 하드웨어 블록의 동작을 어떻게 검증하는지 이해하는 것**이다.

## 함께 읽기

- [ISA를 이해하면 프로세서가 보인다: ARM과 x86, 그리고 Silicon Validation](/notes/isa-arm-x86-silicon-validation/)

## 참고 자료

- [MIT OCW — Computation Structures: Instruction Execution](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/pages/c9/c9s1/)
- [MIT Computation Structures Group — Memo 316, Static Dataflow Machines](https://csg.csail.mit.edu/pubs/memos/Memo-316/Memo-316.pdf)
- [University of London — Introduction to Computer Systems Architecture and Programming](https://www.london.ac.uk/sites/default/files/uploads/is1168-introduction-computer-systems-architecture-programming-study-guide.pdf)
- [Oracle — The Java Virtual Machine Specification, Chapter 6](https://docs.oracle.com/javase/specs/jvms/se8/html/jvms-6.html)
- [Linux Kernel Documentation — Dynamic DMA mapping Guide](https://docs.kernel.org/core-api/dma-api-howto.html)
- [Linux Kernel Documentation — Dynamic DMA mapping using the generic device](https://docs.kernel.org/core-api/dma-api.html)
- [Lauterbach — Armv8 and Armv9 Debugger](https://www2.lauterbach.com/pdf/debugger_armv8v9.pdf)
- [Lauterbach — Trace Tutorial](https://www2.lauterbach.com/pdf/trace_tutorial.pdf)
- [Tesla 공개 채용공고 — Silicon Validation Engineer, SI Hardware](https://www.tesla.com/careers/search/job/post-silicon-validation-engineer-ai-hardware-264647) (일반적인 직무 범위 참고; 특정 제품 구조나 코드의 출처가 아님)
