import { useState } from 'react'
import axios from 'axios'
import './App.css'
import Markdown from 'react-markdown';

function App() {
  const [code, setCode] = useState(`function sum() {
  return 1 + 1;
}`)

const [review, setReview] = useState("");

async function reviewCode() {
  axios.post("http://localhost:3000/ai/get-review", { code }).then((res) => {
    setReview(res.data);
  }).catch((err) => {
    console.log(err);
  })
}
   

  return (
    <>
      <main>
        <div className="left">
          <div className="code">
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              style={{
                fontFamily: '"Fira code","Fira Mono",monospace',
                fontSize: 12,
                border: "1px solid #ddd",
                borderRadius: "5px",
                height: "100%",
                width: "100%",
                padding: "10px",
                backgroundColor: "black",
                color: "white"
              }}
            />
          </div>
          <div onClick={reviewCode} className="review">Review</div>
        </div>
        <div className="right"><Markdown>{review}</Markdown></div>
      </main>
    </>
  )
}

export default App
