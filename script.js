// --- Capybara Image Array (10 Sample Images using relative paths) ---
const capybaraImages = [
    // You must create a folder named 'images' and place these files inside it.
    { url: "images/capy1.jpg", caption: "Capybara chilling in the water." },
    { url: "images/capy2.jpg", caption: "Capybara enjoying a warm bath." },
    { url: "images/capy3.jpg", caption: "A group of capybaras relaxing together." },
    { url: "images/capy4.jpg", caption: "Capybara with a bird on its head." },
    { url: "images/capy5.jpg", caption: "A sleepy capybara yawning." },
    { url: "images/capy6.jpg", caption: "Capybara eating grass." },
    { url: "images/capy7.jpg", caption: "Two capybaras grooming each other." },
    { url: "images/capy8.jpg", caption: "Capybara in the snow (rare sight!)." },
    { url: "images/capy9.jpg", caption: "A baby capybara swimming." },
    { url: "images/capy10.jpg", caption: "Capybara looking thoughtfully into the distance." }
];

const imageElement = document.getElementById('capybara-image');
const captionElement = document.getElementById('caption-text');
const nextButton = document.getElementById('next-button');

let lastIndex = -1;

// Function to get a unique random index
function getRandomIndex(max) {
    let randomIndex;
    do {
        // Generates a random number from 0 up to max-1
        randomIndex = Math.floor(Math.random() * max);
    } while (randomIndex === lastIndex);
    lastIndex = randomIndex;
    return randomIndex;
}

// Function to update the image and caption
function updateCapybara() {
    // 1. Get a random Capybara object from the array
    const randomIndex = getRandomIndex(capybaraImages.length);
    const capybara = capybaraImages[randomIndex];
    
    // 2. Update the image source and alt text
    imageElement.src = capybara.url;
    imageElement.alt = capybara.caption;

    // 3. Update the caption text
    captionElement.textContent = `Image ${randomIndex + 1} of ${capybaraImages.length}: ${capybara.caption}`;
}

// Initial load
updateCapybara();

// Add event listener to the button
nextButton.addEventListener('click', updateCapybara);

// Auto-cycle the images every 8 seconds (optional feature)
const cycleInterval = 8000; // 8 seconds
setInterval(updateCapybara, cycleInterval);