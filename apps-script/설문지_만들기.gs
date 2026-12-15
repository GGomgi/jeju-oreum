/**
 * 제주 여행 불편 사항 설문지 자동 생성 (docs/설문지.md 와 같은 10문항)
 * 사용법: script.google.com > 새 프로젝트 > 이 코드 붙여넣기 > createSurveyForm 실행
 * 실행하면 내 구글 드라이브에 새 구글폼이 만들어지고, 주소가 로그에 나온다.
 */
function createSurveyForm() {
  var form = FormApp.create('제주 여행 불편 사항 설문지');
  form.setDescription('제주 여행 앱을 만들기 위해 여행자가 겪는 불편을 알아보는 설문입니다. 응답은 약 3분 걸리며, 앱 개선 목적으로만 사용합니다.');

  // type: 'radio'(하나 선택) | 'check'(복수 선택) | 'text'(장문형 주관식)
  var questions = [
    { type: 'radio', required: true, title: '연령대를 선택해 주세요.',
      options: ['10대 이하', '20대', '30대', '40대', '50대', '60대 이상'] },
    { type: 'radio', required: true, title: '누구와 함께 제주를 여행하셨나요?',
      options: ['혼자', '친구', '연인·부부', '아이를 동반한 가족', '부모님 등 어르신을 동반한 가족'] },
    { type: 'radio', required: true, title: '제주에서 가장 많이 이용한 교통수단은 무엇인가요?',
      options: ['렌터카', '택시', '버스', '자전거·전동 킥보드', '투어 버스·단체 차량'] },
    { type: 'radio', required: true, title: '이동할 때 가장 불편했던 점은 무엇인가요? (1개 선택)',
      options: ['버스 배차 간격이 길거나 시간표를 알기 어려움', '택시를 잡기 어렵거나 요금이 불확실함', '주차 공간 부족',
                '길 찾기·내비게이션 정보가 부정확함', '관광지 간 이동 시간 예측이 어려움', '불편한 점 없음'] },
    { type: 'radio', required: true, title: '여행 계획을 세울 때 가장 어려웠던 점은 무엇인가요? (1개 선택)',
      options: ['정보가 너무 많아 믿을 만한 곳을 고르기 어려움', '지역별 거리·동선을 파악하기 어려움', '날씨에 따른 일정 변경이 어려움',
                '예약(숙소·식당·체험)이 번거로움', '성수기 혼잡·대기 시간을 예측하기 어려움'] },
    { type: 'radio', required: true, title: '식당·카페를 고를 때 가장 불편했던 점은 무엇인가요? (1개 선택)',
      options: ['후기가 광고인지 진짜인지 구분하기 어려움', '영업시간·휴무일 정보가 다름', '대기 시간을 알 수 없음',
                '현지인이 가는 맛집을 찾기 어려움', '가격 정보가 불투명함', '불편한 점 없음'] },
    { type: 'check', required: true, title: '여행 중 사용한 정보 수단은 무엇인가요? (복수 선택 가능)',
      options: ['포털 지도·검색', 'SNS(인스타그램, 유튜브 등)', '여행 전용 앱', '블로그·후기 글', '현지 안내소·지인 추천'] },
    { type: 'check', required: true, title: '여행 중 겪은 상황 가운데 해당하는 것을 모두 골라 주세요. (복수 선택 가능)',
      options: ['갑작스러운 날씨 변화(비, 강풍, 안개)로 일정이 틀어짐', '도로·관광지가 혼잡해 시간이 지연됨', '외국어·사투리 때문에 소통이 어려움',
                '휴대폰 신호나 데이터가 약한 지역이 있었음', '화장실·쉼터 등 편의시설을 찾기 어려움', '해당 없음'] },
    { type: 'radio', required: true, title: '제주 여행 앱에 가장 필요한 기능은 무엇이라고 생각하시나요? (1개 선택)',
      options: ['실시간 날씨·혼잡도에 맞춘 일정 추천', '대중교통·주차 정보 통합 안내', '식당·카페 실시간 대기·영업 정보',
                '내 위치 주변 편의시설 찾기', '통합 예약 기능', '오프라인에서도 쓸 수 있는 지도'] },
    { type: 'text', required: false,
      title: '제주 여행 중 가장 불편했던 경험과, 앱이 있었다면 어떻게 도움이 되었을지 자유롭게 적어 주세요.' }
  ];

  questions.forEach(function (q) {
    var item;
    if (q.type === 'radio') {
      item = form.addMultipleChoiceItem();
      item.setChoiceValues(q.options);
    } else if (q.type === 'check') {
      item = form.addCheckboxItem();
      item.setChoiceValues(q.options);
    } else {
      item = form.addParagraphTextItem();
    }
    item.setTitle(q.title).setRequired(q.required);
  });

  Logger.log('수정 주소: ' + form.getEditUrl());
  Logger.log('응답 주소(게시 후): ' + form.getPublishedUrl());
}
