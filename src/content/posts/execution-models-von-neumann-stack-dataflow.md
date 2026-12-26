---
title: "명령어는 어떤 순서로 실행될까? 폰 노이만, 스택 머신, 데이터 플로우"
description: "동일한 연산을 세 가지 관점에서 비교하고 데이터 의존성 및 AI 가속기 검증과 연결한다."
date: "2026-12-26"
topic: "architecture"
tags: ["Architecture", "Von Neumann", "Stack Machine", "Dataflow", "AI Accelerator"]
lang: ko
draft: false
---

> 본문의 연산 그래프, 실행 순서와 성능 모델은 이해를 위해 새로 구성한 가상의 예제다. 실제 프로세서 또는 AI 가속기의 내부 구조와 측정값을 나타내지 않는다.

## 같은 계산, 서로 다른 실행 방식

다음과 같은 연산을 컴퓨터가 수행한다고 가정하자.

```c
result = (3 + 5) * (7 - 2);  // 40
```

사람에게는 하나의 수식이지만 컴퓨터는 이를 덧셈, 뺄셈, 곱셈으로 분리해야 한다. 중요한 질문은 각각의 연산을 언제 실행하고, 중간 결과를 어디에 보관하며, 다음 연산에 어떻게 전달하느냐는 것이다.

세 모델을 비교하기 전에 분류의 축을 구분해야 한다.

- **폰 노이만 구조:** 명령어와 데이터를 저장하고 처리하는 기본 컴퓨터 조직.
- **스택 머신:** 피연산자와 중간 결과를 스택으로 표현하는 실행 모델.
- **데이터 플로우:** 연산의 실행 순서를 데이터 의존성을 기반으로 결정하는 모델.

이들은 완전히 상호 배타적인 아키텍처 분류가 아니다. 예를 들어 폰 노이만 방식의 컴퓨터에서 스택 기반 가상 머신을 실행할 수 있다.

## 폰 노이만 구조: 명령어 중심의 실행

폰 노이만 구조의 핵심은 프로그램의 명령어도 데이터처럼 메모리에 저장한다는 stored-program 개념이다.

```text
+----------------------------------------+
| CPU                                    |
| Control Unit / PC / Registers / ALU    |
+----------------------------------------+
                   |
            Memory interface
                   |
+----------------------------------------+
| Main Memory                            |
| Program instructions | Application data|
+----------------------------------------+
```

전통적인 제어 흐름(Control Flow) 실행 모델에서는 Program Counter(PC)가 다음 명령어를 찾기 위한 기준이 된다. CPU는 명령어를 인출(fetch), 해석(decode), 실행(execute)하며 결과를 저장한다. 다음 PC는 순차 진행 또는 분기·예외 등에 의해 결정된다.

위 수식을 레지스터 기반의 가상 ISA로 표현하고, R0~R3에 각각 3, 5, 7, 2가 준비되어 있다고 가정하자.

```asm
ADD R4, R0, R1    ; 8
SUB R5, R2, R3    ; 5
MUL R6, R4, R5    ; 40
```

덧셈과 뺄셈의 중간 결과를 레지스터에 저장하고, 곱셈 명령어가 이를 읽는다. 실제 CPU가 명령어를 항상 하나씩 순차적으로 실행한다는 것은 아니다. 파이프라인과 Out-of-Order Execution을 지원하는 코어는 독립적인 연산을 내부적으로 겹쳐 실행할 수 있다.


<iframe src="/interactive/architecture-lab.html?demo=vonneumann" title="폰 노이만 실행 과정" width="100%" height="525" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=vonneumann)

### 폰 노이만 병목 (Von Neumann Bottleneck)

연산 유닛의 처리 능력이 충분해도 필요한 명령어와 데이터를 메모리 시스템에서 적절한 속도로 공급하지 못하면 성능은 제한된다.

```text
Execution units ← Cache hierarchy ← Memory controller ← DRAM
       ↑                     데이터 공급 지연 / 대역폭 제한
       └──────────── Stall ──────────────────────────┘
```

캐시, prefetch, burst transfer, outstanding request 등은 데이터 공급 효율을 개선하거나 접근 지연을 숨기는 데 활용된다.

폰 노이만 구조와 Harvard 구조를 비교할 때는 명령어와 데이터의 저장·접근 경로를 구분해야 한다. 많은 현대 CPU는 명령어와 데이터에 서로 다른 L1 캐시를 두면서 더 상위의 메모리 공간은 공유하는 modified Harvard 형태를 사용한다. 이는 제어 흐름 방식과 별개의 문제다.

## 스택 머신: 피연산자를 어떻게 전달할 것인가?

레지스터 기반 머신은 명령어에서 연산 대상 레지스터를 직접 지정한다. 스택 머신은 여러 연산의 피연산자를 Operand Stack의 상단에서 가져오도록 정의한다.

```asm
PUSH 3
PUSH 5
ADD
PUSH 7
PUSH 2
SUB
MUL
```

위 코드는 특정 가상 머신의 실제 문법이 아닌 교육용 의사 명령어다. ADD, SUB, MUL은 스택에서 두 값을 꺼내 연산하고 결과를 다시 넣는다.

| Instruction | Operand Stack (bottom → top) |
| --- | --- |
| 초기 상태 | [] |
| PUSH 3 | [3] |
| PUSH 5 | [3, 5] |
| ADD | [8] |
| PUSH 7 | [8, 7] |
| PUSH 2 | [8, 7, 2] |
| SUB | [8, 5] |
| MUL | [40] |

SUB와 같이 피연산자 순서가 중요한 연산에서는 먼저 꺼낸 값 2가 오른쪽 피연산자이며, 그 다음 값 7에서 빼야 한다.

스택 머신은 많은 명령어에 피연산자 레지스터 번호를 직접 인코딩하지 않아도 되므로 간결한 명령어 표현이 가능하다. 반면 스택 깊이, 피연산자 순서, 스택 조작에 대한 정확한 관리가 필요하다. 직접적인 명령어 스트림에서 병렬성을 추출하는 작업도 까다로울 수 있다.

JVM의 바이트코드는 Operand Stack을 기반으로 하는 대표적인 가상 머신 모델이다. 그러나 가상 머신이 실제 레지스터 기반 프로세서에서 실행될 때 JIT 컴파일러가 스택 값을 물리 레지스터로 배치하는 등 다양한 최적화가 가능하다. 추상적인 스택 연산 횟수와 실제 메모리 접근 횟수가 반드시 같지는 않다.

함수 호출의 Call Stack과 스택 머신의 Operand Stack도 구분해야 한다. 전자는 호출 프레임과 반환·지역 상태 등을 관리하며, 후자는 연산에 필요한 값을 전달하는 실행 규약이다.


<iframe src="/interactive/architecture-lab.html?demo=stack" title="Operand stack 단계별 시뮬레이션" width="100%" height="625" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=stack)

## 데이터 플로우 모델: 데이터가 준비되면 실행한다

데이터 플로우 모델에서는 프로그램을 연산 노드(Node)와 데이터 의존성 연결(Edge)로 표현한다. 입력 토큰이 준비된 연산은 실행 가능 상태가 된다.

```text
    3      5           7      2
     \    /             \    /
      ADD                SUB
       |                  |
       8                  5
        \                /
         +------ MUL ---+
                  |
                 40
```

ADD와 SUB 사이에는 데이터 의존성이 없으므로 별도의 실행 자원이 있다면 병렬로 처리할 수 있다. MUL은 두 연산의 결과가 모두 필요하므로 후속 단계에 놓인다.

| 구성 요소 | 의미 |
| --- | --- |
| Node | 연산 또는 계산을 수행하는 단위 |
| Edge | 노드 사이의 데이터 전달 및 의존성 |
| Token | 노드로 전달되는 데이터 |
| Firing Rule | 입력 토큰이 준비되는 등 노드가 실행될 수 있는 조건 |

순수한 데이터 플로우 실행에서는 전역 PC가 하나의 명령어 순서를 지정하는 방식 대신, 데이터 의존성이 실행을 결정하는 핵심 규칙이다. 실제 시스템에서는 연산 자원, 토큰 버퍼, 출력 공간, 제어 의존성 등 추가 조건도 고려해야 한다.


<iframe src="/interactive/architecture-lab.html?demo=dataflow" title="Dataflow graph 단계별 시뮬레이션" width="100%" height="580" loading="lazy" style="display:block;border:0;max-width:100%;margin:16px 0;"></iframe>

[시뮬레이션을 별도 탭에서 열기](/interactive/architecture-lab.html?demo=dataflow)

### 병렬성은 어디에서 발생하는가?

각 연산이 한 타임 슬롯을 차지하고 ADD와 SUB를 수행할 독립적인 실행 자원이 존재한다고 단순화해 보자.

| 슬롯 | 순차 실행 예시 | 데이터 의존성 기반 실행 예시 |
| --- | --- | --- |
| 1 | ADD | ADD + SUB |
| 2 | SUB | MUL |
| 3 | MUL | 완료 |

이 모델의 데이터 의존성 그래프에서 가장 긴 연산 경로(Critical Path)는 2단계다. 서로 독립적인 작업을 병렬화하면 완료 시간을 줄일 가능성이 있다.

다만 이 숫자는 실제 CPU의 클록 수 또는 성능 측정치가 아니다. 현대의 Out-of-Order CPU 역시 동일한 데이터 의존성을 분석해 독립 명령을 병렬 실행할 수 있으므로, 이 예만으로 데이터 플로우 머신이 범용 CPU보다 항상 빠르다고 주장할 수 없다.

## AI 가속기: 연산보다 데이터 이동이 더 큰 문제가 될 수 있다

AI 모델의 연산은 tensor, matrix multiplication, activation 등의 의존성 그래프로 표현할 수 있다.

```text
Input tensors / Weights
            ↓
      Matrix Multiply
            ↓
        Activation
            ↓
       Output tensor
```

가속기 설계에서는 연산의 병렬화뿐 아니라 입력과 가중치를 얼마나 재사용할 수 있는지, 중간 결과를 어디에 저장하고 전달할지, 외부 메모리를 얼마나 자주 접근할지가 중요하다.

예를 들어 행렬 곱셈을 여러 처리 요소(Processing Elements)에 분배하는 Systolic Array는 값과 부분 합을 규칙적으로 전달하고 재사용하는 구현 방식의 한 예다. 하지만 Systolic Array와 순수 데이터 플로우 머신은 동의어가 아니다. NPU와 GPU 역시 각각 명령어, 스케줄러, 데이터 이동 엔진 등 여러 접근방식을 결합할 수 있다.

핵심은 연산량 자체만이 아니라 **필요한 데이터가 필요한 연산 유닛에 제때 공급되는가**다.

## SoC 및 가속기 검증에는 어떻게 적용할까?

가상의 가속기가 입력 버퍼를 처리해 출력 버퍼를 생성한다고 하자.

```text
Host CPU → Submit workload → DMA / Input buffer
                                   ↓
                            Accelerator compute
                                   ↓
Host CPU ← Completion event ← Output buffer
```

여기서 완료 시간이 느리거나 결과가 틀리는 원인은 연산 유닛뿐 아니라 호스트의 요청 제출, 메모리 전달, 동기화, 데이터 의존성, 완료 이벤트 등 여러 단계에 존재할 수 있다.

| 검증 관점 | 확인할 사항 |
| --- | --- |
| Correctness | 기대 결과와 출력 데이터 일치, 경계 입력 |
| Dependency | 아직 준비되지 않은 입력으로 후속 연산이 시작되지 않는가 |
| Synchronization | 완료 신호와 출력 데이터의 관찰 순서가 맞는가 |
| Memory | DMA 주소, 버퍼 소유권, 데이터 재사용 및 이동 |
| Performance | 단일 요청 latency, 지속적인 throughput, stall |
| Stress | 연속 요청, 버퍼 포화, 병렬 부하에서 정상적인 진행 |

검증에서는 대기 시간을 하나의 숫자로만 측정하지 않고, 요청 제출, 입력 준비, 연산 완료, 출력 확인 시점을 가능한 범위에서 분리하는 것이 유용하다. Latency와 Throughput은 서로 다른 성능 지표다. 입력 크기, 요청 동시성, 메모리 위치 등의 변수를 하나씩 변경하며 병목을 좁힐 수 있다.

## 세 모델의 핵심 비교

| 구분 | 전통적인 폰 노이만 제어 흐름 | 스택 머신 | 데이터 플로우 |
| --- | --- | --- | --- |
| 관찰의 중심 | 명령어의 제어 흐름 | 피연산자 스택 | 연산 의존성 |
| 실행 기준 | PC가 정하는 명령 흐름 | 명령 흐름과 스택 상태 | 입력 토큰 등 실행 조건 |
| 중간 결과 | 레지스터 또는 메모리 | 추상 Operand Stack | 토큰 및 노드 간 연결 |
| 대표적인 강점 | 범용 프로그램 표현 | 간결한 연산 표현 | 독립 연산의 병렬화 |
| 유의할 점 | 데이터 공급 및 제어 병목 | 스택 관리 및 의존성 | 자원, 버퍼, 토큰 및 의존성 관리 |

## 정리

같은 계산을 수행하더라도 명령어 중심, 피연산자 중심, 데이터 의존성 중심이라는 서로 다른 관점에서 실행을 이해할 수 있다.

- 폰 노이만 구조는 저장된 명령어를 실행하는 컴퓨터의 기본 조직을 설명한다.
- 스택 머신은 연산에 필요한 피연산자와 결과를 전달하는 방법을 설명한다.
- 데이터 플로우 모델은 어떤 연산이 언제 실행될 수 있는지를 데이터 의존성으로 설명한다.

이러한 차이를 이해하면 CPU로부터 AI 가속기까지 실행 구조를 비교할 수 있다. 특히 SoC를 검증할 때는 **올바른 연산 결과와 데이터가 공급되는 타이밍을 함께 살피는 것**이 중요하다.

## 함께 읽기

- [ISA를 이해하면 프로세서가 보인다: ARM과 x86, 그리고 Silicon Validation](/notes/isa-arm-x86-silicon-validation/)

## References

- [MIT OpenCourseWare — Computation Structures: Instruction Execution](https://ocw.mit.edu/courses/6-004-computation-structures-spring-2017/pages/c9/c9s1/)
- [University of London — Introduction to Computer Systems Architecture and Programming](https://www.london.ac.uk/sites/default/files/uploads/is1168-introduction-computer-systems-architecture-programming-study-guide.pdf)
- [Oracle — The Java Virtual Machine Specification, Chapter 6](https://docs.oracle.com/javase/specs/jvms/se8/html/jvms-6.html)
- [MIT Computation Structures Group — Memo 316, Static Dataflow Machines](https://csg.csail.mit.edu/pubs/memos/Memo-316/Memo-316.pdf)
