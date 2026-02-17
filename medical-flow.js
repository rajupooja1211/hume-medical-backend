// function getNextQuestion(session) {
//   const count = session.messages.filter((m) => m.role === "user").length;

//   const questions = [
//     "Hello. What brings you in today?",
//     "How long have you been experiencing this?",
//     "On a scale of 1 to 10, how severe is it?",
//     "Where exactly is it located?",
//     "Are you experiencing any other symptoms?",
//     "Are you currently taking any medications?",
//     "Do you have any allergies?",
//     "Thank you. Let me summarize your case.",
//   ];

//   return (
//     questions[count] || "Thank you. A doctor will review your case shortly."
//   );
// }
function getNextQuestion(session) {
  // Filter for real user turns to ensure we stay in sync
  const realUserMessages = session.messages.filter((m) => m.role === "user");
  const count = realUserMessages.length;

  const questions = [
    "How are you? Are you feeling better today,  we would like to assess your energy and comfort? On a scale from 0 to 10, with 0 being feeling great and 10 being in bed most of the time. ", // Forced by server (index 0)
    "Did you encounter any morning stiffness that made it hard to move?", // index 1
    "Just how long did the stiffness linger, how long does it take to be the best you feel all day ?", // index 2
    "Do feel discomfort of your upper or lower extremities? ", // index 3
    "I’m really sorry to hear that you’re experiencing discomfort. Can you tell me which joints are causing you pain?", // index 4
    "Have you noticed any new swelling in joints? or has any existing swelling worsened?", //index 5
    "Please upload the photo of your swollen fingers for the care team to review.", // index 6
    "Are there any additional symptoms you’re experiencing, such as fever, fatigue, Rash?", // index 7
  ];

  // If the user just said their first thing (e.g. "I feel sick"),
  // count is 1, so we correctly trigger questions[1].
  return (
    questions[count] || "Thank you. A doctor will review your case shortly."
  );
}

module.exports = { getNextQuestion };
