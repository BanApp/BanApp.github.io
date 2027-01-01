---
title: "FSM을 이용한 CPU 제어와 메모리 Handshake"
description: "상태별 제어 신호, Memory Wait와 Request/Response의 의미를 클록 단위 예제로 정리한다."
date: "2027-01-01"
topic: "architecture"
tags: ["FSM", "Control Unit", "Handshake", "Ready Valid", "Memory Wait"]
lang: ko
draft: false
---

Multi-cycle CPU에서 명령어는 여러 단계를 거치고, 명령어 종류에 따라 다음 단계가 달라진다. Control Unit은 현재 실행 상태와 명령어, 조건 신호를 이용해 Datapath를 제어한다.

## 1. FSM으로 실행 순서 표현하기

FSM(Finite State Machine)은 유한한 상태와 상태 전이 규칙으로 동작을 표현한다. CPU 제어기의 경우 현재 상태를 저장하는 레지스터, 다음 상태를 결정하는 논리, 출력 제어 신호를 만드는 논리가 필요하다.

```text
현재 상태 + Opcode + 조건 신호
            |
    Next-state logic
            |
       다음 상태
            |
       Clock edge
            |
       현재 상태

현재 상태 + 필요 조건 --> Datapath 제어 신호
```

Multi-cycle CPU의 기본 실행 경로를 간단히 나타내면 다음과 같다.

```text
FETCH -> DECODE -> EXEC -> ALU_WB -> FETCH     (ALU)
FETCH -> DECODE -> ADDR -> MEM_READ -> LOAD_WB -> FETCH (LW)
FETCH -> DECODE -> ADDR -> MEM_WRITE -> FETCH  (SW)
FETCH -> DECODE -> BRANCH -> FETCH            (BEQ/BNE)
```

명령어 종류에 따라 DECODE에서 서로 다른 상태로 이동하며, Load와 Store는 주소 계산 상태를 공유할 수 있다.

## 2. 상태별 제어 신호

다음 표는 메모리 접근이 각 Memory 단계에서 완료되는 기본 모델이다. 명령어 메모리 및 데이터 메모리 포트를 공유할 수 있으며, 실제 회로의 신호 이름은 구현에 따라 달라진다.

| 상태 | 필요한 주요 제어 | 동작 |
|---|---|---|
| FETCH | IRWrite, PCWrite | IR에 명령어 저장, PC+4 |
| DECODE | AWrite, BWrite, 필요 시 ALUOutWrite | 피연산자 저장, 분기 목표 주소 사전 계산 |
| EXEC | ALUOutWrite | ALU 연산 결과 저장 |
| ADDR | ALUOutWrite | 유효 주소 계산 |
| MEM_READ | MDRWrite | 읽은 데이터를 MDR에 저장 |
| MEM_WRITE | MemWrite | B 값을 주소에 저장 |
| ALU_WB | RegWrite | ALUOut을 목적 레지스터에 기록 |
| LOAD_WB | RegWrite | MDR을 목적 레지스터에 기록 |
| BRANCH | 조건부 PCWrite | 피연산자 비교 후 조건에 맞으면 ALUOut의 분기 목표 선택 |

예를 들어 LOAD_WB와 ALU_WB에서는 RegWrite가 둘 다 활성화되지만 Writeback MUX가 선택하는 데이터가 다르다. BEQ의 경우 A와 B를 비교하여 조건에 따라 PC 갱신 여부가 달라진다.

Write Enable이 활성화되지 않은 레지스터는 값을 유지한다. 모든 상태에서 무조건 레지스터나 메모리를 갱신하는 것이 아니다.

## 3. 메모리가 즉시 응답하지 않으면?

실제 메모리 시스템은 정해진 한 클록 안에 읽기 데이터가 돌아온다고 가정할 수 없다. 그래서 요청 수락과 응답 완료를 서로 다른 사건으로 표현할 수 있다.

아래는 한 번에 하나의 Load만 진행하는 단순한 인터페이스 예시다. 실제 AXI 전체 채널 구조를 재현하지는 않는다.

| 신호 | 의미 |
|---|---|
| req_valid | 주소와 요청이 유효함 |
| req_ready | 수신 측이 요청을 받을 수 있음 |
| resp_valid | 응답 데이터가 유효함 |
| resp_ready | CPU가 응답을 받을 수 있음 |

요청은 req_valid와 req_ready가 모두 1인 클록 경계에서 한 번 수락한다. 응답도 resp_valid와 resp_ready가 모두 1인 경계에서 전달한다. 전송이 이루어지기 전에는 송신 측이 VALID와 그에 대응하는 데이터를 유지하는 Ready/Valid 규칙을 가정한다.

```text
ADDR --> READ_REQ --> READ_WAIT --> LOAD_WB --> FETCH
             |           |
             + stay      + stay
        요청 미수락     응답 미도착
```

READ_REQ에서 요청이 한 번 받아들여지면 READ_WAIT로 이동하므로 같은 요청을 매 클록 반복 수락시키지 않는다.

## 4. 사이클별 Handshake 예제

R8=0x2000, Immediate=16으로 주소 0x2010이 이미 계산되어 있다고 하자. 응답 데이터는 0x12345678이다.

표는 각 클록의 시작 상태와 끝 경계에서 일어나는 동작을 나타낸다.

| 클록 | 상태 | req_valid | req_ready | resp_valid | resp_ready | 경계에서의 동작 |
|---:|---|---:|---:|---:|---:|---|
| 1 | READ_REQ | 1 | 0 | 0 | 0 | 주소 유지, 요청 미수락 |
| 2 | READ_REQ | 1 | 1 | 0 | 0 | 요청 수락, READ_WAIT로 이동 |
| 3 | READ_WAIT | 0 | - | 0 | 1 | 응답 대기 |
| 4 | READ_WAIT | 0 | - | 0 | 1 | 응답 대기 |
| 5 | READ_WAIT | 0 | - | 1 | 1 | MDR에 데이터 기록 |
| 6 | LOAD_WB | 0 | - | 0 | 0 | 목적 레지스터 기록 |

요청은 두 번째 클록에서 수락됐지만 데이터는 다섯 번째 클록에서 전달된다. 중간에는 요청을 다시 보내지 않으며, 응답이 도착하기 전에는 MDR을 갱신하지 않는다.

기본 5단계 Datapath에 이 인터페이스를 적용하면 Fetch, Decode, Address 세 단계 이후 표의 여섯 클록이 이어져 총 9클록이다. 즉시 응답하는 이상적 모델과는 서로 다른 타이밍 가정이다.

## 5. FSM을 C 조건문으로 표현하기

다음 코드는 READ_REQ 이후 경로만 발췌한 사이클 모델이다. R배열 등은 기존 CPU 상태라고 가정한다.

```c
switch (state) {
case READ_REQ:
    if (req_ready) {
        /* req_valid는 READ_REQ일 때 1 */
        state = READ_WAIT;
    }
    break;

case READ_WAIT:
    if (resp_valid) {
        /* resp_ready는 READ_WAIT일 때 1 */
        mdr = resp_data;
        state = LOAD_WB;
    }
    break;

case LOAD_WB:
    if (rt != 0u)
        r[rt] = mdr;
    state = FETCH;
    break;
}
```

switch 문을 한 번 호출할 때 한 클록을 표현한다. 요청 주소는 READ_REQ에서 유지하고, 응답 데이터는 READ_WAIT에서만 기록한다. 목적 레지스터가 R0이면 기록을 생략한다.

이 예제에서는 응답이 요청 수락 이후 도착하며, 예외·동시 요청·타임아웃은 구현하지 않는다. 실제 하드웨어에서는 조합 경로와 클록 경계, Reset 및 프로토콜별 규칙까지 정의해야 한다.

## 6. 요청 수락과 데이터 완료는 다르다

Ready/Valid는 한 채널의 전송 규칙이다. 예를 들어 AXI에서는 Read Address와 Read Data가 분리되어 있고, Write Address, Write Data, Write Response도 별도 채널로 구성된다. 주소를 수락했다고 해서 읽기 데이터가 준비된 것은 아니며, 쓰기 요청의 일부 채널 전송만으로 전체 쓰기가 완료됐다고 볼 수도 없다.

CPU에서 명령어 실행 완료, 인터커넥트에서 트랜잭션 완료, 장치에서 실제 동작 완료는 각각 다른 경계다. 어느 상태가 어떤 조건에서 갱신되는지 먼저 이해해야 한다.

## 정리

FSM은 각 클록의 제어 신호와 다음 상태를 결정한다. 메모리 지연이 가변적인 경우 요청을 수락한 시점과 응답을 받은 시점을 분리하며, 응답이 유효할 때만 결과 레지스터를 갱신한다.

## 함께 읽기

- [Multi-cycle CPU의 Datapath와 중간 레지스터](/notes/multi-cycle-cpu-datapath/)
- [Microsequencer와 Microprogrammed Control](/notes/microsequencer-and-control-store/)
- [SoC IP 드라이버와 기능 검증](/notes/soc-ip-driver-and-validation/)

## 참고 자료

- [K-MOOC — 컴퓨터구조 및 모바일프로세서](https://lms.kmooc.kr/course/view.php?id=1573), 6주차
- [Arm AMBA AXI Protocol Specification, IHI 0022J — Channel handshake](https://documentation-service.arm.com/static/63ff0ebd56ea36189d4e7ee7), A3.2
