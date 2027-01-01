---
title: "Microsequencer와 Microprogrammed Control"
description: "Hardwired FSM과 Control Store 기반 제어를 비교하고, Microinstruction과 다음 상태 선택을 예제로 이해한다."
date: "2027-01-01"
topic: "architecture"
tags: ["Control Unit", "Microsequencer", "Microcode", "FSM", "Microarchitecture"]
lang: ko
draft: false
---

Multi-cycle CPU에 필요한 Control Signal은 상태마다 다르다. 앞에서는 FSM의 상태와 전이 조건으로 그 흐름을 표현했다. 이번에는 동일한 제어를 테이블에 저장하고 순서대로 실행하는 Microprogrammed Control을 살펴본다.

## 1. Hardwired Control과 Microprogrammed Control

Hardwired Control에서는 현재 상태, Opcode, 조건 신호를 조합 논리에 입력하여 다음 상태와 제어 신호를 계산한다. Microprogrammed Control에서는 일부 또는 전체 제어 정보를 Control Store에서 읽는다.

| 항목 | Hardwired Control | Microprogrammed Control |
|---|---|---|
| 제어 신호 생성 | 조합 논리 및 상태 레지스터 | 저장된 Microinstruction과 디코더 |
| 다음 상태 선택 | 상태 전이 논리 | Microsequencer |
| 변경 | 논리 설계 변경이 필요할 수 있음 | 저장 구조와 접근 권한에 따라 내용 변경 가능 |
| 설계 고려 | 논리 복잡도와 타이밍 | 저장소 크기, 읽기 시간, 디코딩 |

두 방식 모두 순차 제어를 구현할 수 있으며, 하나가 항상 더 빠르거나 모든 명령어에 적합하다고 단정할 수 없다. 실제 CPU는 두 접근을 조합할 수도 있다.

## 2. Microinstruction과 일반 명령어의 차이

일반 기계어는 ISA에 정의된 프로그램 명령어다. Microinstruction은 CPU 내부에서 Datapath의 제어 신호와 다음 제어 상태를 지정하는 구현 정보다.

```text
Program memory: lw $t2, 16($t0)
                 |
                IR
                 |
        Opcode / dispatch
                 |
         Microsequencer
                 |
         Microinstruction
                 |
     ALU, MUX, Register Write Enable
```

일반 PC는 다음에 Fetch할 프로그램 명령어의 주소를 저장한다. Micro-PC(μPC)는 Control Store에서 읽을 제어 항목의 주소 또는 상태 인덱스를 저장한다. μPC가 변한다고 해서 ISA의 PC가 항상 변하는 것은 아니다.

## 3. Microsequencer 구성

```text
       Opcode / 조건 신호
              |
              v
      Next-address logic <----- Next selector
              |                       ^
              v                       |
             μPC ---> Control Store --+
                            |
                      Control word
                            |
                         Datapath
```

Control Store는 ROM 등으로 구성할 수 있다. 쓰기 가능한 저장소로 구현할 수도 있지만 모든 CPU의 Microcode가 소프트웨어에서 수정 가능하다는 뜻은 아니다.

Microinstruction에 저장할 수 있는 정보는 다음과 같다.

- ALU 연산 및 입력 선택
- PC, IR, ALUOut 등 레지스터의 Write Enable
- Memory Request 및 Writeback 데이터 선택
- 다음 상태를 순차 이동, 분기, 유지, Opcode Dispatch 등으로 결정할 정보

## 4. 간단한 Control Store 테이블

아래는 6주차의 즉시 응답하는 메모리 모델에 맞춘 독자적인 교육용 테이블이다. 각 항목은 하나의 클록에서 수행할 주요 동작과 다음 μPC를 추상적으로 나타낸다.

| μPC | 이름 | 제어 동작 | 다음 μPC |
|---|---|---|---|
| 0 | FETCH | IR ← Mem[PC], PC ← PC+4 | 1 |
| 1 | DECODE | A ← rs, B ← rt | opcode dispatch |
| 2 | ADDR | ALUOut ← A+Immediate | LW이면 3, SW이면 5 |
| 3 | READ | MDR ← Mem[ALUOut] | 4 |
| 4 | LOAD_WB | rt ← MDR | 0 |
| 5 | STORE | Mem[ALUOut] ← B | 0 |
| 6 | ALU_EXEC | ALUOut ← A+B | 7 |
| 7 | ALU_WB | rd ← ALUOut | 0 |

예제의 지원 명령어는 LW, SW, ADDU 세 가지로 제한한다. Immediate 부호 확장, 실제 Write Enable, R0의 고정값 등은 Datapath의 규칙으로 유지한다고 가정한다.

| 일반 명령어 | 실행하는 μPC 순서 |
|---|---|
| LW | 0 → 1 → 2 → 3 → 4 |
| SW | 0 → 1 → 2 → 5 |
| ADDU | 0 → 1 → 6 → 7 |

각 경로는 명령어가 완료되면 0으로 돌아가 다음 명령어를 가져온다. 일반 명령어 하나를 다섯 클록으로 실행할 수 있는 이유를 Micro-PC의 흐름에서 확인할 수 있다.

## 5. 다음 주소를 선택하는 로직

다음 Microinstruction을 무조건 μPC+1에서 읽는다면 모든 명령어가 동일한 경로를 거쳐야 한다. 실제로는 조건에 따라 다음 주소를 변경할 수 있어야 한다.

```text
NEXT        : μPC + 1
JUMP        : Microinstruction이 지정한 주소
HOLD        : 현재 μPC 유지
DISPATCH    : Opcode에 대응하는 주소
CONDITIONAL : 조건에 따라 주소 선택
```

예를 들어 LW와 SW는 ADDR까지 공유하지만 이후 다른 Microinstruction으로 분기한다. 메모리 대기 상태에서는 응답이 없을 때 HOLD, 응답이 들어오면 Writeback으로 이동하게 구성할 수 있다. 다만 요청 수락 후 동일 트랜잭션을 중복 발행하지 않도록 요청 상태와 응답 상태를 분리하거나 별도 상태를 유지해야 한다.

실제 Microinstruction의 형식은 구현마다 다르다. 직접적인 제어 비트가 많으면 디코딩이 단순해질 수 있고, 여러 제어 동작을 인코딩하면 저장소 폭은 줄어들지만 디코딩 논리가 추가된다.

## 6. ISA와 Microarchitecture를 다시 구분하기

같은 ADDU를 실행한 두 CPU의 최종 레지스터 값은 ISA 규칙에 따라 일치해야 한다. 내부에서 어떤 제어 상태를 몇 개 거치는지, Microcode가 있는지는 ISA의 프로그램 결과와 별개다.

Microinstruction은 일반 펌웨어의 C 코드나 어셈블리 명령어와 같은 층의 코드가 아니다. 최신 CPU의 내부 Microcode 및 Micro-op 구조도 위의 단순한 교육 모델과 반드시 같지 않다. 또한 RISC라는 이유만으로 항상 Hardwired 방식이라고 단정할 수 없다.

## 정리

Microsequencer는 Control Store에 저장된 제어 정보의 실행 순서를 결정한다. 이 구조는 복잡한 FSM을 제어 테이블과 다음 주소 선택 논리로 표현하는 방법 중 하나다. 명령어의 의미와 이를 실행하는 내부 제어 절차를 구분하는 것이 핵심이다.

## 함께 읽기

- [FSM을 이용한 CPU 제어와 메모리 Handshake](/notes/cpu-fsm-and-memory-handshake/)
- [CPU 성능 지표와 실행 시간](/notes/cpu-performance-cpi-ipc/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573), 7주차
- [MIT 6.823 — Microprogramming](https://ocw.mit.edu/courses/6-823-computer-system-architecture-fall-2005/resources/l04_microprog/)
