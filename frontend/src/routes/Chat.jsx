import { useState } from 'react'
import { chatStream } from '../api'

function Chat() {
    const [messages, setMessages] = useState([])
    const [input, setInput] = useState('')

    async function send(e) {
        e.preventDefault()

        const question = { role: 'user', content: input }
        const answer = { role: 'assistant', content: '' }
        const history = [...messages, question]
        setMessages([...history, answer])
        setInput('')

        await chatStream(history, (text) => {
            setMessages(prev => {
                const last = prev[prev.length - 1]
                const updated = {...last, content: last.content + text}
                return [...prev.slice(0, -1), updated]
            })
        })
    }

    return (
        <div className="container">
            <h1>여행 도우미</h1>
            <form action="" onSubmit={send}>
                <input type="text" value={input} onChange={e => setInput(e.target.value)} />
                <button>보내기</button>
            </form>
            { messages.map((message,index) => {
                return <p key={index}>{ message.role === 'user' ? '사용자' : 'AI' }: { message.content }</p>
            }) }
        </div>
    )
}

export default Chat