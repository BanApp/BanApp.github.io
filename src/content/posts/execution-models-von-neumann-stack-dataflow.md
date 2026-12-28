---
title: "컴퓨터 실행 모델: 폰 노이만, 스택 머신, 데이터 플로우"
description: "동일한 계산을 세 실행 모델로 표현하고 명령어 흐름과 데이터 의존성, SoC의 데이터 이동을 비교한다."
date: "2026-12-26"
topic: "architecture"
tags: ["Architecture", "Von Neumann", "Stack Machine", "Dataflow", "SoC"]
lang: ko
draft: false
---

세 가지 실행 모델을 같은 계산으로 비교한다. PC로 명령어를 추적하는 방식, 스택으로 피연산자를 관리하는 방식, 입력 데이터가 준비되면 연산을 실행하는 방식의 차이를 정리하고 SoC의 데이터 이동에 적용해 본다.

> 시뮬레이션, 코드, 수치는 설명용 예제이며 실제 칩의 측정 결과가 아니다.

## 1. 실행 모델 비교

다음 계산을 수행한다고 가정하자.

```c
result = (3 + 5) * (7 - 2); // 40
```

CPU는 이를 덧셈, 뺄셈, 곱셈으로 나누어 처리한다. 어떤 순서로 명령어를 실행하는지, 데이터가 어디에 저장되는지, 결과가 언제 다음 연산에 전달되는지가 중요하다.

세 개념은 서로 다른 분류 기준을 설명한다.

| 개념 | 핵심 질문 | 관련 이론 |
|---|---|---|
| 폰 노이만 구조 | 명령어와 데이터는 어디에서 공급되는가? | CPU 실행 흐름, 메모리 병목 |
| 스택 머신 | 피연산자와 중간 결과를 어떻게 표현하는가? | 피연산자 표현과 명령어 구조 |
| 데이터 플로우 | 어떤 데이터가 준비되면 연산을 시작할 수 있는가? | 데이터 의존성, 병렬 실행, IP 간 동기화 |

이 셋은 상호 배타적인 컴퓨터 분류가 아니다. 예를 들어 폰 노이만 컴퓨터에서 스택 기반 가상 머신을 실행할 수 있고, 현대 CPU도 내부적으로 데이터 의존성을 고려해 명령어를 스케줄링한다.

## 2. 폰 노이만 구조와 Stored Program

폰 노이만 구조의 핵심은 두 가지다.

- **Stored Program:** 프로그램의 명령어와 데이터를 메모리에 저장한다. 같은 하드웨어에서도 저장된 프로그램을 바꾸면 다른 작업을 수행할 수 있다.
- **Sequential Execution:** 전통적인 제어 흐름 모델은 PC(Program Counter, x86에서는 IP/RIP)를 통해 실행할 명령어 위치를 추적한다. 일반적으로 다음 명령어로 진행하며, 분기나 점프는 실행 흐름을 바꾼다. PC의 구체적인 의미와 갱신 방식은 ISA에 따라 다르다.

CPU의 제어 장치는 명령어를 인출하고 해독하며 실행에 필요한 연산과 상태 갱신을 제어한다. 아래는 메모리 접근을 포함할 수 있는 개념적 실행 흐름이며 실제 파이프라인 단계 수는 구현마다 다르다.

```text
Memory / Cache
     │ 명령어 및 데이터 공급
     ▼
Fetch → Decode → Execute → Memory access → Result update
              │                        │
        Register File             PC / Registers
```

AArch64의 가상 실행 예제에서 X0~X3에 3, 5, 7, 2가 들어 있다면 다음처럼 표현할 수 있다.

```asm
ADD X4, X0, X1    // X4 = 8
SUB X5, X2, X3    // X5 = 5
MUL X6, X4, X5    // X6 = 40
```

아래 시뮬레이션은 같은 계산을 가상의 R 레지스터 모델로 표현한다. AArch64 예제와 달리 초기 메모리에서 4개의 입력을 LOAD하고, ADD·SUB·MUL을 실행한 뒤 결과를 STORE한다. 레지스터 이름과 명령어 수는 다르지만 계산 및 데이터 의존성은 같다. 가상 ISA의 R0는 쓰기 가능한 일반 레지스터이며 MIPS의 하드와이어드 zero register와 다르다.

ISA는 명령어의 관찰 가능한 동작을 정의한다. 실제 Fetch, Decode, Pipeline, Cache 및 Out-of-Order Execution의 구현은 코어마다 다르다. 명령어가 프로그램에 기록된 순서와 내부 처리 순서가 반드시 같지는 않다. 하드웨어는 해당 ISA가 허용하는 관찰 결과를 만들어야 한다.

<iframe src="/interactive/architecture-lab.html?demo=vonneumann" title="폰 노이만 실행 과정" width="100%" height="740" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=vonneumann)

### PC와 Control Flow, Basic Block

명령어를 순차적으로 실행한다는 것은 항상 주소가 증가한다는 뜻이 아니다. 예를 들어 가상의 고정 길이 4바이트 명령어에서 정상적인 fall-through의 다음 주소는 PC + 4이고, branch나 jump가 실행되면 다음 주소가 바뀔 수 있다. x86처럼 명령어 길이가 가변적인 ISA에는 PC + 4 규칙을 그대로 적용할 수 없다.

```text
0x1000  CMP R0, #0
0x1004  BEQ done     ; R0가 0이면 done으로 이동
0x1008  ADD R1, R1, #1
0x100C  B   done
done:
0x1010  RET
```

- **Control Flow:** 조건 분기, 무조건 점프, 함수 호출과 복귀 등으로 실행 순서가 결정된다.
- **Basic Block:** 첫 명령어로만 진입하며 마지막 명령어에서만 제어가 블록 바깥으로 나갈 수 있는 최대 연속 명령어 구간이다. 이 예제의 블록은 0x1000~0x1004, 0x1008~0x100C, 0x1010이다.
현대 CPU의 내부 fetch나 실행 순서는 성능 향상을 위해 달라질 수 있지만 ISA가 정의한 관찰 가능한 동작은 유지해야 한다.

### Von Neumann Bottleneck

전통적인 Von Neumann bottleneck은 명령어와 데이터가 CPU와 메모리 사이의 제한된 전송 자원을 공유하면서 생기는 병목을 말한다. 현대 시스템에서는 Cache, Fabric, DRAM의 대역폭과 지연 및 경합도 실행 성능에 영향을 준다. 연산 유닛이 빠르더라도 필요한 데이터가 늦게 전달되면 실행이 지연될 수 있다.

```text
CPU / GPU / DMA 등의 요청
          ↓
      SoC Fabric (NoC)
          ↓
 Memory Controller / DRAM
```

여러 IP가 동시에 메모리를 요청하면 Fabric과 메모리 컨트롤러의 경합으로 지연이 증가할 수 있다. 현대 CPU가 명령어용 L1 Cache와 데이터용 L1 Cache를 분리하더라도 상위 레벨의 자원은 공유할 수 있다.

## 3. Stack Machine과 Operand Stack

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

위 명령어는 교육용 의사 명령어다. 중위 표기식 `(3 + 5) * (7 - 2)`를 후위 표기식 `3 5 + 7 2 - *`로 바꾸면 스택 연산과 자연스럽게 대응된다. 이 예제의 이항 연산은 먼저 pop한 값을 오른쪽 피연산자로, 다음 pop한 값을 왼쪽 피연산자로 정의한다. 피연산자 순서는 ISA 명세가 정하며 엔디언과는 별개다.

스택 기반 명령어 ADD·SUB·MUL은 레지스터 번호를 명시하지 않아 짧게 인코딩할 수 있다. 반면 값의 순서를 맞추기 위한 추가 스택 조작이 필요할 수 있다. PUSH처럼 즉시값을 명시하는 명령어도 있으므로 모든 스택 명령어가 무피연산자 형식인 것은 아니다. 명령어 크기나 실행 성능은 실제 ISA와 프로그램에 따라 달라진다.

스택 머신의 Operand Stack은 C/C++ 함수 호출에 사용되는 Call Stack과 다른 개념이다. JVM 등에서 스택 기반 명령어를 사용하지만, 실제 CPU에서 이를 실행할 때 중간 값은 물리 레지스터로 최적화될 수 있다. 스택 연산 횟수를 실제 메모리 접근 횟수로 간주할 수 없다.

<iframe src="/interactive/architecture-lab.html?demo=stack" title="Operand stack 단계별 시뮬레이션" width="100%" height="625" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=stack)

## 4. Dataflow와 데이터 의존성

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

연산 간 의존 관계를 그래프로 표현하면 어떤 연산을 병렬로 실행할 수 있는지 확인하기 쉽다. 실제 실행에는 입력 준비뿐 아니라 연산 유닛과 버퍼 가용성, 제어 흐름, 자원 경합도 영향을 준다.

<iframe src="/interactive/architecture-lab.html?demo=dataflow" title="Dataflow graph 단계별 시뮬레이션" width="100%" height="580" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=dataflow)

### 입력 토큰과 Reservation Station

데이터 플로우의 연산 노드는 입력값과 준비 상태를 관리한다. 필요한 입력 토큰이 모두 도착하면 노드가 실행 가능한 상태가 되고, 실행이 끝난 뒤 결과 토큰을 후속 연산에 전달한다. 출력이 여러 연산의 입력이면 각 의존 관계를 따라 전달할 수 있다.

현대 Out-of-Order CPU는 이와 유사한 데이터 의존성 기반 스케줄링을 사용한다. 예를 들어 Reservation Station 또는 issue queue에 대기 중인 명령어는 소스 피연산자가 준비되고 실행 유닛을 사용할 수 있을 때 발행된다. 결과 전달로 후속 명령어가 준비될 수 있다. 많은 비순차 실행 CPU는 reorder buffer 등의 기구를 이용해 ISA가 요구하는 정확한 architectural state와 예외 처리를 유지한다. 이는 CPU가 순수 데이터 플로우 머신이라는 의미가 아니다.

### SoC IP 사이의 데이터 의존성

CPU 명령어 사이뿐 아니라 SoC의 IP 사이에도 데이터 의존성이 있다. 예를 들어 Camera Interface가 프레임을 저장하고, 다른 IP가 그 프레임을 처리한다면 다음 조건이 성립해야 한다.

```text
Camera Interface → DMA → Input Buffer
                             ↓ 입력 준비 완료
                         Processing IP
                             ↓ 연산 및 출력 완료
                         Output Buffer → Host CPU
```

처리 IP가 입력을 읽기 전에 Camera/DMA의 작업이 끝나야 한다. 또한 Host CPU가 결과를 읽기 전에 IP가 출력 버퍼 갱신을 완료해야 한다. 이러한 흐름은 NPU뿐 아니라 GPU, 영상 처리 IP, 네트워크 컨트롤러, 복사 엔진 등에도 적용할 수 있다. 순수 데이터 플로우 아키텍처와 동일하다는 뜻은 아니다.

## 5. Simple ISA Calculator

간단한 ISA를 직접 정의해 동작을 소프트웨어로 재현하면 명령어의 의미와 하드웨어 구현을 분리해 이해할 수 있다. 2주차 실습은 텍스트 명령어를 해석하는 계산기이며, 실제 CPU의 ISA나 사이클 정밀 시뮬레이터가 아니다.

다음은 수업의 아이디어를 확장한 독립적인 학습 예제다. R0~R9를 0으로 초기화하고, 산술 연산 결과는 R0에 기록한다. M은 지정한 레지스터에 값을 복사하며 H는 실행을 끝낸다.

```text
M R1 0x3
M R2 0x5
+ R1 R2
M R3 R0
- 0x7 0x2
* R3 R0
H
```

| 명령어 | 주요 상태 변경 |
|---|---|
| M R1 0x3 | R1 = 3 |
| M R2 0x5 | R2 = 5 |
| + R1 R2 | R0 = 8 |
| M R3 R0 | R3 = 8 |
| - 0x7 0x2 | R0 = 5 |
| * R3 R0 | R0 = 40 |
| H | 실행 종료 |

실행기는 입력을 한 줄 읽고 opcode 및 operand를 파싱한 다음, 레지스터 또는 즉시값을 평가하여 각 명령어의 상태 변화를 적용한다. LOAD/STORE가 없는 이 예제에서도 명령어를 해석하고 상태를 변경하는 반복 구조를 이해할 수 있다.

확장할 때는 나눗셈 및 0으로 나누기, 잘못된 레지스터 번호·opcode·피연산자 수, 정수 표현의 범위와 오버플로 규칙을 명시한다. Jump는 다음 명령어 위치를 변경하고, Compare와 조건부 Branch를 추가하면 조건문과 반복문까지 구현할 수 있다. 이때 주소 또는 줄 번호의 기준, 비교 결과의 동등 조건, 잘못된 목적지 처리 역시 ISA의 일부로 정의한다.

## 6. Instruction Count와 Cycle Count

Instruction Count는 완료된 명령어 수를, Cycle Count는 측정 구간에서 소비한 클록 사이클 수를 의미한다.

| 가상의 측정값 | 코드 A | 코드 B |
|---|---:|---:|
| Instructions | 100 | 60 |
| Cycles | 200 | 300 |
| CPI | 2 | 5 |

동일 클록에서 B는 더 적은 명령어를 수행하지만 실행에 더 많은 사이클을 소비한다. Cache Miss, Pipeline Stall, Fabric/DRAM 경합 등 원인은 다양하다. 해당 예시는 실측값이 아니다.

Latency는 한 작업을 완료하는 데 걸리는 시간이고, Throughput은 단위 시간당 처리량이다. 명령어 수, CPI, 클록 주파수는 CPU 실행 시간에 함께 영향을 준다.

## 정리

- Stored Program, PC, Control Flow는 프로그램의 실행 흐름을 설명한다.
- Operand Stack은 중간 값을 스택에 저장하고, Dataflow는 입력이 준비되는 시점에 따라 연산할 수 있다.
- 간단한 ISA 실행기는 명령어와 상태 갱신 규칙을 소프트웨어로 표현한다.
- 명령어 수와 클록 사이클 수는 서로 다른 개념이다.

## 함께 읽기

- [CPU 명령어 실행 결과와 하드웨어 디버깅](/notes/instruction-state-debugging/)
- [SoC IP 드라이버와 기능 검증](/notes/soc-ip-driver-and-validation/)

- [ARM과 x86의 ISA 비교](/notes/isa-arm-x86-silicon-validation/)

## 참고 자료

- [MIT OCW — Computation Structures: Instruction Execution](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/pages/c9/c9s1/)
- [MIT Computation Structures Group — Memo 316, Static Dataflow Machines](https://csg.csail.mit.edu/pubs/memos/Memo-316/Memo-316.pdf)
- [University of London — Introduction to Computer Systems Architecture and Programming](https://www.london.ac.uk/sites/default/files/uploads/is1168-introduction-computer-systems-architecture-programming-study-guide.pdf)
- [Oracle — The Java Virtual Machine Specification, Chapter 6](https://docs.oracle.com/javase/specs/jvms/se8/html/jvms-6.html)
- [Linux Kernel Documentation — Dynamic DMA mapping Guide](https://docs.kernel.org/core-api/dma-api-howto.html)
- [Linux Kernel Documentation — Dynamic DMA mapping using the generic device](https://docs.kernel.org/core-api/dma-api.html)


