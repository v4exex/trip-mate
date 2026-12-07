import { useState } from 'react'
import { api } from '../api.js'
import PlaceCard from "./PlaceCard.jsx";

function Search() {
    const [query, setQuery] = useState('')
    const [places, setPlaces] = useState([])

    async function send(e) {
        e.preventDefault()
        const data = await api('/api/places/similar?q=' + query)
        console.log('크합:', data);
        
        setPlaces(data)
    }

    return (
        <div className="container">
            <h1>Search</h1>
            <form action="" onSubmit={send}>
                <input type="text" value={query} onChange={e => setQuery(e.target.value)} />
                <button>찾기</button>
            </form>
            { places.map((place) =>  
                <div key={place.contentid} >
                    <PlaceCard place={place} />
                </div>
            ) }

        </div>
    )
}

export default Search